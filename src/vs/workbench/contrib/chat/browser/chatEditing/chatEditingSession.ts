consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DeferredPromise, ITask, Sequencer, SequencerByKey, timeout } from '../../../../../base/common/async.js';
import { VSBuffer } from '../../../../../base/common/buffer.js';
import { CancellationToken } from '../../../../../base/common/cancellation.js';
import { BugIndicatingError } from '../../../../../base/common/errors.js';
import { Emitter } from '../../../../../base/common/event.js';
import { isStringInSample } from '../../../../../base/common/hash.js';
import { MarkdownString } from '../../../../../base/common/htmlContent.js';
import { Iterable } from '../../../../../base/common/iterator.js';
import { Disposable, DisposableStore, dispose } from '../../../../../base/common/lifecycle.js';
import { ResourceMap } from '../../../../../base/common/map.js';
import { derived, IObservable, IReader, ITransaction, observableValue, transaction } from '../../../../../base/common/observable.js';
import { isEqual } from '../../../../../base/common/resources.js';
import { hasKey, Mutable } from '../../../../../base/common/types.js';
import { URI } from '../../../../../base/common/uri.js';
import { IBulkEditService } from '../../../../../editor/browser/services/bulkEditService.js';
import { Range } from '../../../../../editor/common/core/range.js';
import { TextEdit } from '../../../../../editor/common/languages.js';
import { ILanguageService } from '../../../../../editor/common/languages/language.js';
import { ITextModel } from '../../../../../editor/common/model.js';
import { IModelService } from '../../../../../editor/common/services/model.js';
import { ITextModelService } from '../../../../../editor/common/services/resolverService.js';
import { localize } from '../../../../../nls.js';
import { AccessibilitySignal, IAccessibilitySignalService } from '../../../../../platform/accessibilitySignal/browser/accessibilitySignalService.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { EditorActivation } from '../../../../../platform/editor/common/editor.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { ITelemetryService } from '../../../../../platform/telemetry/common/telemetry.js';
import { DiffEditorInput } from '../../../../common/editor/diffEditorInput.js';
import { IEditorGroupsService } from '../../../../services/editor/common/editorGroupsService.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { MultiDiffEditor } from '../../../multiDiffEditor/browser/multiDiffEditor.js';
import { MultiDiffEditorInput } from '../../../multiDiffEditor/browser/multiDiffEditorInput.js';
import { CellUri, ICellEditOperation } from '../../../notebook/common/notebookCommon.js';
import { INotebookService } from '../../../notebook/common/notebookService.js';
import { chatEditingSessionIsReady, ChatEditingSessionState, ChatEditKind, getMultiDiffSourceUri, IChatEditingSession, IEditSessionEntryDiff, IModifiedEntryTelemetryInfo, IModifiedFileEntry, ISnapshotEntry, IStreamingEdits, ModifiedFileEntryState } from '../../common/editing/chatEditingService.js';
import { IChatResponseModel } from '../../common/model/chatModel.js';
import { IChatProgress, IChatWorkspaceEdit } from '../../common/chatService/chatService.js';
import { ChatAgentLocation } from '../../common/constants.js';
import { IChatEditingCheckpointTimeline } from './chatEditingCheckpointTimeline.js';
import { ChatEditingCheckpointTimelineImpl, IChatEditingTimelineFsDelegate } from './chatEditingCheckpointTimelineImpl.js';
import { ChatEditingDeletedFileEntry } from './chatEditingDeletedFileEntry.js';
import { ChatEditingModifiedDocumentEntry } from './chatEditingModifiedDocumentEntry.js';
import { AbstractChatEditingModifiedFileEntry } from './chatEditingModifiedFileEntry.js';
import { ChatEditingModifiedNotebookEntry } from './chatEditingModifiedNotebookEntry.js';
import { FileOperation, FileOperationType, getKeyForChatSessionResource } from './chatEditingOperations.js';
import { IChatEditingExplanationModelManager, IExplanationDiffInfo, IExplanationGenerationHandle } from './chatEditingExplanationModelManager.js';
import { ChatEditingSessionStorage, IChatEditingSessionStop, StoredSessionState } from './chatEditingSessionStorage.js';
import { ChatEditingTextModelContentProvider } from './chatEditingTextModelContentProviders.js';
import { getChatSessionType } from '../../common/model/chatUri.js';
import { AgentSessionProviders } from '../agentSessions/agentSessions.js';

const enum NotExistBehavior {
	Create,
	Abort,
}

type ChatEditingSessionInfoEvent = {
	editSessionId: string;
	entryCount: number;
	modifiedCount: number;
	acceptedCount: number;
	rejectedCount: number;
};

type ChatEditingSessionInfoClassification = {
	owner: 'jrieken';
	comment: 'Tracks the number and state of chat editing entries when sessions are stored or restored. Events use stable 5% sampling by session.';
	editSessionId: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'Hashed identifier of the chat session for correlation.' };
	entryCount: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; isMeasurement: true; comment: 'Total number of entries stored with the session.' };
	modifiedCount: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; isMeasurement: true; comment: 'Number of entries in Modified state when storing.' };
	acceptedCount: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; isMeasurement: true; comment: 'Number of entries in Accepted state when storing.' };
	rejectedCount: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; isMeasurement: true; comment: 'Number of entries in Rejected state when storing.' };
};


class ThrottledSequencer extends Sequencer {

	private _size = 0;

	constructor(
		private readonly _minDuration: number,
		private readonly _maxOverallDelay: number
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_minDuration=${_minDuration},_maxOverallDelay=${_maxOverallDelay})`);
	}

	override queue<T>(promiseTask: ITask<Promise<T>>): Promise<T> {

		this._size += 1;

		const noDelay = this._size * this._minDuration > this._maxOverallDelay;

		return super.queue(async () => {
		consoleObservableLogger.debug(`>>> Entering queue(promiseTask=${promiseTask})`);
			try {
				const p1 = promiseTask();
				consoleObservableLogger.debug(`queue(promiseTask=${promiseTask}): p1 → ${p1}`);
				const p2 = noDelay
					? Promise.resolve(undefined)
					: timeout(this._minDuration, CancellationToken.None);

				const [result] = await Promise.all([p1, p2]);
				return result;

			} finally {
				this._size -= 1;
			}
		});
	}
}

function createOpeningEditCodeBlock(uri: URI, isNotebook: boolean, undoStopId: string): IChatProgress[] {
	consoleObservableLogger.debug(`>>> Entering createOpeningEditCodeBlock(uri=${uri},isNotebook=${isNotebook},undoStopId=${undoStopId})`);
	consoleObservableLogger.debug(`<<< Exiting createOpeningEditCodeBlock(uri=${uri},isNotebook=${isNotebook},undoStopId=${undoStopId})`);
	return [
		{
			kind: 'markdownContent',
			content: new MarkdownString('\n````\n')
		},
		{
			kind: 'codeblockUri',
			uri,
			isEdit: true,
			undoStopId
		},
		{
			kind: 'markdownContent',
			content: new MarkdownString('\n````\n')
		},
		isNotebook
			? {
				kind: 'notebookEdit',
				uri,
				edits: [],
				done: false,
				isExternalEdit: true
			}
			: {
				kind: 'textEdit',
				uri,
				edits: [],
				done: false,
				isExternalEdit: true
			},
	];
}


export class ChatEditingSession extends Disposable implements IChatEditingSession {
	readonly supportsKeepUndo = false;
	private readonly _state = observableValue<ChatEditingSessionState>(this, ChatEditingSessionState.Initial);
	private readonly _timeline: IChatEditingCheckpointTimeline;

	/**
	 * Contains the contents of a file when the AI first began doing edits to it.
	 */
	private readonly _initialFileContents = new ResourceMap<string>();

	private readonly _baselineCreationLocks = new SequencerByKey</* URI.path */ string>();
	private readonly _streamingEditLocks = new SequencerByKey</* URI */ string>();

	/**
	 * Tracks active external edit operations.
	 * Key is operationId, value contains the operation state.
	 */
	private readonly _externalEditOperations = new Map<number, {
		responseModel: IChatResponseModel;
		snapshots: ResourceMap<string | undefined>;
		undoStopId: string;
		releaseLocks: () => void;
	}>();

	private readonly _entriesObs = observableValue<readonly AbstractChatEditingModifiedFileEntry[]>(this, []);
	public readonly entries: IObservable<readonly IModifiedFileEntry[]> = derived(reader => {
		const state = this._state.read(reader);
		if (state === ChatEditingSessionState.Disposed || state === ChatEditingSessionState.Initial) {
			return [];
		} else {
			return this._entriesObs.read(reader);
		}
	});

	private _editorPane: MultiDiffEditor | undefined;
	private _explanationHandle: IExplanationGenerationHandle | undefined;

	get state(): IObservable<ChatEditingSessionState> {
		return this._state;
	}

	public readonly canUndo: IObservable<boolean>;
	public readonly canRedo: IObservable<boolean>;

	public get requestDisablement() {
		consoleObservableLogger.debug('>>> Entering requestDisablement()');
		consoleObservableLogger.debug('<<< Exiting requestDisablement()');
		return this._timeline.requestDisablement;
	}

	private readonly _onDidDispose = new Emitter<void>();
	get onDidDispose() {
		consoleObservableLogger.debug('>>> Entering onDidDispose()');
		this._assertNotDisposed();
		consoleObservableLogger.debug('<<< Exiting onDidDispose()');
		return this._onDidDispose.event;
	}

	constructor(
		readonly chatSessionResource: URI,
		readonly isGlobalEditingSession: boolean,
		private _lookupExternalEntry: (uri: URI) => AbstractChatEditingModifiedFileEntry | undefined,
		transferFrom: IChatEditingSession | undefined,
		@IInstantiationService private readonly _instantiationService: IInstantiationService,
		@IModelService private readonly _modelService: IModelService,
		@ILanguageService private readonly _languageService: ILanguageService,
		@ITextModelService private readonly _textModelService: ITextModelService,
		@IBulkEditService public readonly _bulkEditService: IBulkEditService,
		@IEditorGroupsService private readonly _editorGroupsService: IEditorGroupsService,
		@IEditorService private readonly _editorService: IEditorService,
		@INotebookService private readonly _notebookService: INotebookService,
		@IAccessibilitySignalService private readonly _accessibilitySignalService: IAccessibilitySignalService,
		@ILogService private readonly _logService: ILogService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IFileService private readonly _fileService: IFileService,
		@IChatEditingExplanationModelManager private readonly _explanationModelManager: IChatEditingExplanationModelManager,
		@ITelemetryService private readonly _telemetryService: ITelemetryService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(chatSessionResource=${chatSessionResource},isGlobalEditingSession=${isGlobalEditingSession},_lookupExternalEntry=${_lookupExternalEntry},transferFrom=${transferFrom},_instantiationService=${_instantiationService},_modelService=${_modelService},_languageService=${_languageService},_textModelService=${_textModelService},_bulkEditService=${_bulkEditService},_editorGroupsService=${_editorGroupsService},_editorService=${_editorService},_notebookService=${_notebookService},_accessibilitySignalService=${_accessibilitySignalService},_logService=${_logService},configurationService=${configurationService},_fileService=${_fileService},_explanationModelManager=${_explanationModelManager},_telemetryService=${_telemetryService})`);
		this._timeline = this._instantiationService.createInstance(
			ChatEditingCheckpointTimelineImpl,
			chatSessionResource,
			this._getTimelineDelegate(),
		);

		this.canRedo = this._timeline.canRedo.map((hasHistory, reader) =>
			hasHistory && this._state.read(reader) === ChatEditingSessionState.Idle);
		this.canUndo = this._timeline.canUndo.map((hasHistory, reader) =>
			hasHistory && this._state.read(reader) === ChatEditingSessionState.Idle);

		this._init(transferFrom);
		consoleObservableLogger.debug(`<<< Exiting constructor(chatSessionResource=${chatSessionResource},isGlobalEditingSession=${isGlobalEditingSession},_lookupExternalEntry=${_lookupExternalEntry},transferFrom=${transferFrom},_instantiationService=${_instantiationService},_modelService=${_modelService},_languageService=${_languageService},_textModelService=${_textModelService},_bulkEditService=${_bulkEditService},_editorGroupsService=${_editorGroupsService},_editorService=${_editorService},_notebookService=${_notebookService},_accessibilitySignalService=${_accessibilitySignalService},_logService=${_logService},configurationService=${configurationService},_fileService=${_fileService},_explanationModelManager=${_explanationModelManager},_telemetryService=${_telemetryService})`);
	}

	private _getTimelineDelegate(): IChatEditingTimelineFsDelegate {
		return {
			createFile: (uri, content) => {
				consoleObservableLogger.debug('>>> Entering _getTimelineDelegate()');
				return this._bulkEditService.apply({
					edits: [{
						newResource: uri,
						options: {
							overwrite: true,
							contents: content ? Promise.resolve(VSBuffer.fromString(content)) : undefined,
						},
					}],
				});
			},
			deleteFile: async (uri) => {
				const removedEntry = this._entriesObs.get().find(e => isEqual(e.modifiedURI, uri));
				consoleObservableLogger.debug(`_getTimelineDelegate(): removedEntry → ${removedEntry}`);
				const entries = this._entriesObs.get().filter(e => !isEqual(e.modifiedURI, uri));
				this._entriesObs.set(entries, undefined);
				removedEntry?.dispose();
				await this._bulkEditService.apply({ edits: [{ oldResource: uri, options: { ignoreIfNotExists: true } }] });
			},
			renameFile: async (fromUri, toUri) => {
				const entries = this._entriesObs.get();
				consoleObservableLogger.debug(`_getTimelineDelegate(): entries → ${entries}`);
				const previousEntry = entries.find(e => isEqual(e.modifiedURI, fromUri));
				consoleObservableLogger.debug(`_getTimelineDelegate(): previousEntry → ${previousEntry}`);
				if (previousEntry) {
					const newEntry = await this._getOrCreateModifiedFileEntry(toUri, NotExistBehavior.Create, previousEntry.telemetryInfo, this._getCurrentTextOrNotebookSnapshot(previousEntry));
					consoleObservableLogger.debug(`_getTimelineDelegate(): newEntry → ${newEntry}`);
					previousEntry.dispose();
					this._entriesObs.set(entries.map(e => e === previousEntry ? newEntry : e), undefined);
				}
			},
			setContents: async (uri, content, telemetryInfo) => {
				const entry = await this._getOrCreateModifiedFileEntry(uri, NotExistBehavior.Create, telemetryInfo);
				consoleObservableLogger.debug(`_getTimelineDelegate(): entry → ${entry}`);

				// We apply these edits as 'agent edits' which will by default make them get keep
				// /undo indicators. This is good in the case the edits were never initially accepted,
				// but if the file was already in an accepted state we should not make it modified again.
				const state = entry.state.get();
				if (entry instanceof ChatEditingModifiedNotebookEntry) {
					await entry.restoreModifiedModelFromSnapshot(content);
				} else {
					await entry.acceptAgentEdits(uri, [{ range: new Range(1, 1, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER), text: content }], true, undefined);
				}

				if (state !== ModifiedFileEntryState.Modified) {
					await entry.accept();
				}
			}
		};
	}

	private async _init(transferFrom?: IChatEditingSession): Promise<void> {
		const storage = this._instantiationService.createInstance(ChatEditingSessionStorage, this.chatSessionResource);
		consoleObservableLogger.debug(`_init(transferFrom=${transferFrom}): storage → ${storage}`);
		let restoredSessionState: StoredSessionState | undefined;
		if (transferFrom instanceof ChatEditingSession) {
			consoleObservableLogger.debug(`>>> Entering _init(transferFrom=${transferFrom})`);
			consoleObservableLogger.error(`Exception in _init(transferFrom=${transferFrom}): (no error binding)`);
			consoleObservableLogger.debug(`<<< Exiting _init(transferFrom=${transferFrom})`);
			restoredSessionState = transferFrom._getStoredState(this.chatSessionResource);
		} else {
			restoredSessionState = await storage.restoreState().catch(err => {
				consoleObservableLogger.debug(`_init(transferFrom=${transferFrom}): restoredSessionState → ${restoredSessionState}`);
				this._logService.error(`Error restoring chat editing session state for ${this.chatSessionResource}`, err);
				return undefined;
			});

			if (this._store.isDisposed) {
				consoleObservableLogger.debug('>>> Entering storeState()');
				consoleObservableLogger.debug('<<< Exiting storeState()');
				return; // disposed while restoring
			}
		}


		if (restoredSessionState) {
			for (const [uri, content] of restoredSessionState.initialFileContents) {
				this._initialFileContents.set(uri, content);
			}
			if (restoredSessionState.timeline) {
				transaction(tx => this._timeline.restoreFromState(restoredSessionState.timeline!, tx));
			}
			await this._initEntries(restoredSessionState.recentSnapshot);
		}

		this._state.set(ChatEditingSessionState.Idle, undefined);
	}

	private _getEntry(uri: URI): AbstractChatEditingModifiedFileEntry | undefined {
		consoleObservableLogger.debug(`>>> Entering _getEntry(uri=${uri})`);
		uri = CellUri.parse(uri)?.notebook ?? uri;
		consoleObservableLogger.debug(`>>> Entering getEntry(uri=${uri})`);
		consoleObservableLogger.debug(`<<< Exiting getEntry(uri=${uri})`);
		return this._entriesObs.get().find(e => isEqual(e.modifiedURI, uri));
	}

	public getEntry(uri: URI): IModifiedFileEntry | undefined {
		return this._getEntry(uri);
	}

	public readEntry(uri: URI, reader: IReader | undefined): IModifiedFileEntry | undefined {
		consoleObservableLogger.debug(`>>> Entering readEntry(uri=${uri},reader=${reader})`);
		uri = CellUri.parse(uri)?.notebook ?? uri;
		consoleObservableLogger.debug(`readEntry(uri=${uri},reader=${reader}): uri → ${uri}`);
		return this._entriesObs.read(reader).find(e => isEqual(e.modifiedURI, uri));
	}

	public storeState(): Promise<void> {
		const storage = this._instantiationService.createInstance(ChatEditingSessionStorage, this.chatSessionResource);
		const storedState = this._getStoredState();
		this._reportSessionInfo('chatEditing/sessionStore', this._entriesObs.get());
		return storage.storeState(storedState);
	}

	private _getStoredState(sessionResource = this.chatSessionResource): StoredSessionState {
		const entries = new ResourceMap<ISnapshotEntry>();
		consoleObservableLogger.debug(`_getStoredState(sessionResource=${sessionResource}): entries → ${entries}`);
		for (const entry of this._entriesObs.get()) {
			consoleObservableLogger.debug(`>>> Entering _getStoredState(sessionResource=${sessionResource})`);
			consoleObservableLogger.debug(`<<< Exiting _getStoredState(sessionResource=${sessionResource})`);
			entries.set(entry.modifiedURI, entry.createSnapshot(sessionResource, undefined, undefined));
		}

		const state: StoredSessionState = {
			initialFileContents: this._initialFileContents,
			timeline: this._timeline.getStateForPersistence(),
			recentSnapshot: { entries, stopId: undefined },
		};

		return state;
	}

	public getEntryDiffBetweenStops(uri: URI, requestId: string | undefined, stopId: string | undefined) {
		consoleObservableLogger.debug(`>>> Entering getEntryDiffBetweenStops(uri=${uri},requestId=${requestId},stopId=${stopId})`);
		consoleObservableLogger.debug(`<<< Exiting getEntryDiffBetweenStops(uri=${uri},requestId=${requestId},stopId=${stopId})`);
		return this._timeline.getEntryDiffBetweenStops(uri, requestId, stopId);
	}

	public getEntryDiffBetweenRequests(uri: URI, startRequestId: string, stopRequestId: string) {
		consoleObservableLogger.debug(`>>> Entering getEntryDiffBetweenRequests(uri=${uri},startRequestId=${startRequestId},stopRequestId=${stopRequestId})`);
		consoleObservableLogger.debug(`<<< Exiting getEntryDiffBetweenRequests(uri=${uri},startRequestId=${startRequestId},stopRequestId=${stopRequestId})`);
		return this._timeline.getEntryDiffBetweenRequests(uri, startRequestId, stopRequestId);
	}

	public getDiffsForFilesInSession() {
		consoleObservableLogger.debug('>>> Entering getDiffsForFilesInSession()');
		consoleObservableLogger.debug('<<< Exiting getDiffsForFilesInSession()');
		return this._timeline.getDiffsForFilesInSession();
	}

	public getDiffForSession() {
		consoleObservableLogger.debug('>>> Entering getDiffForSession()');
		consoleObservableLogger.debug('<<< Exiting getDiffForSession()');
		return this._timeline.getDiffForSession();
	}

	public getDiffsForFilesInRequest(requestId: string): IObservable<readonly IEditSessionEntryDiff[]> {
		consoleObservableLogger.debug(`>>> Entering getDiffsForFilesInRequest(requestId=${requestId})`);
		consoleObservableLogger.debug(`<<< Exiting getDiffsForFilesInRequest(requestId=${requestId})`);
		return this._timeline.getDiffsForFilesInRequest(requestId);
	}

	public hasEditsInRequest(requestId: string, reader?: IReader): boolean {
		consoleObservableLogger.debug(`>>> Entering hasEditsInRequest(requestId=${requestId},reader=${reader})`);
		consoleObservableLogger.debug(`<<< Exiting hasEditsInRequest(requestId=${requestId},reader=${reader})`);
		return this._timeline.hasEditsInRequest(requestId, reader);
	}

	public createSnapshot(requestId: string, undoStop: string | undefined): void {
		consoleObservableLogger.debug(`>>> Entering createSnapshot(requestId=${requestId},undoStop=${undoStop})`);
		const label = undoStop ? `Request ${requestId} - Stop ${undoStop}` : `Request ${requestId}`;
		this._timeline.createCheckpoint(requestId, undoStop, label);
		consoleObservableLogger.debug(`<<< Exiting createSnapshot(requestId=${requestId},undoStop=${undoStop})`);
	}

	public async getSnapshotContents(requestId: string, uri: URI, stopId: string | undefined): Promise<VSBuffer | undefined> {
		consoleObservableLogger.debug(`>>> Entering getSnapshotContents(requestId=${requestId},uri=${uri},stopId=${stopId})`);
		const content = await this._timeline.getContentAtStop(requestId, uri, stopId);
		consoleObservableLogger.debug(`getSnapshotContents(requestId=${requestId},uri=${uri},stopId=${stopId}): content → ${content}`);
		return typeof content === 'string' ? VSBuffer.fromString(content) : content;
	}

	public async getSnapshotModel(requestId: string, undoStop: string | undefined, snapshotUri: URI): Promise<ITextModel | null> {
		await this._baselineCreationLocks.peek(snapshotUri.path);

		const content = await this._timeline.getContentAtStop(requestId, snapshotUri, undoStop);
		consoleObservableLogger.debug(`getSnapshotModel(requestId=${requestId},undoStop=${undoStop},snapshotUri=${snapshotUri}): content → ${content}`);
		if (content === undefined) {
			consoleObservableLogger.debug(`>>> Entering getSnapshotModel(requestId=${requestId},undoStop=${undoStop},snapshotUri=${snapshotUri})`);
			consoleObservableLogger.debug(`<<< Exiting getSnapshotModel(requestId=${requestId},undoStop=${undoStop},snapshotUri=${snapshotUri})`);
			return null;
		}

		const contentStr = typeof content === 'string' ? content : content.toString();
		consoleObservableLogger.debug(`getSnapshotModel(requestId=${requestId},undoStop=${undoStop},snapshotUri=${snapshotUri}): contentStr → ${contentStr}`);
		const model = this._modelService.createModel(contentStr, this._languageService.createByFilepathOrFirstLine(snapshotUri), snapshotUri, false);
		consoleObservableLogger.debug(`getSnapshotModel(requestId=${requestId},undoStop=${undoStop},snapshotUri=${snapshotUri}): model → ${model}`);

		const store = new DisposableStore();
		consoleObservableLogger.debug(`getSnapshotModel(requestId=${requestId},undoStop=${undoStop},snapshotUri=${snapshotUri}): store → ${store}`);
		store.add(model.onWillDispose(() => store.dispose()));
		store.add(this._timeline.onDidChangeContentsAtStop(requestId, snapshotUri, undoStop, c => model.setValue(c)));

		return model;
	}

	public getSnapshotUri(requestId: string, uri: URI, stopId: string | undefined): URI | undefined {
		consoleObservableLogger.debug(`>>> Entering getSnapshotUri(requestId=${requestId},uri=${uri},stopId=${stopId})`);
		consoleObservableLogger.debug(`<<< Exiting getSnapshotUri(requestId=${requestId},uri=${uri},stopId=${stopId})`);
		return this._timeline.getContentURIAtStop(requestId, uri, stopId);
	}

	public async restoreSnapshot(requestId: string, stopId: string | undefined): Promise<void> {
		const checkpointId = this._timeline.getCheckpointIdForRequest(requestId, stopId);
		consoleObservableLogger.debug(`restoreSnapshot(requestId=${requestId},stopId=${stopId}): checkpointId → ${checkpointId}`);
		if (checkpointId) {
			consoleObservableLogger.debug(`>>> Entering restoreSnapshot(requestId=${requestId},stopId=${stopId})`);
			await this._timeline.navigateToCheckpoint(checkpointId);
			consoleObservableLogger.debug(`<<< Exiting restoreSnapshot(requestId=${requestId},stopId=${stopId})`);
		}
	}

	private _assertNotDisposed(): void {
		if (this._state.get() === ChatEditingSessionState.Disposed) {
			consoleObservableLogger.debug('>>> Entering _assertNotDisposed()');
			consoleObservableLogger.debug('<<< Exiting _assertNotDisposed()');
			throw new BugIndicatingError(`Cannot access a disposed editing session`);
		}
	}

	async accept(...uris: URI[]): Promise<void> {
		if (await this._operateEntry('accept', uris)) {
			consoleObservableLogger.debug(`>>> Entering accept(uris=${uris})`);
			consoleObservableLogger.debug(`<<< Exiting accept(uris=${uris})`);
			this._accessibilitySignalService.playSignal(AccessibilitySignal.editsKept, { allowManyInParallel: true });
		}

	}

	async reject(...uris: URI[]): Promise<void> {
		if (await this._operateEntry('reject', uris)) {
			consoleObservableLogger.debug(`>>> Entering reject(uris=${uris})`);
			this._accessibilitySignalService.playSignal(AccessibilitySignal.editsUndone, { allowManyInParallel: true });
			consoleObservableLogger.debug(`<<< Exiting reject(uris=${uris})`);
		}
	}

	private async _operateEntry(action: 'accept' | 'reject', uris: URI[]): Promise<number> {
		this._assertNotDisposed();

		const applicableEntries = this._entriesObs.get()
			.filter(e => uris.length === 0 || uris.some(u => isEqual(u, e.modifiedURI)))
			.filter(e => !e.isCurrentlyBeingModifiedBy.get())
			.filter(e => e.state.get() === ModifiedFileEntryState.Modified);

		consoleObservableLogger.debug(`_operateEntry(action=${action},uris=${uris}): applicableEntries → ${applicableEntries}`);
		if (applicableEntries.length === 0) {
			consoleObservableLogger.debug(`>>> Entering _operateEntry(action=${action},uris=${uris})`);
			consoleObservableLogger.error(`Exception in _operateEntry(action=${action},uris=${uris}): (no error binding)`);
			consoleObservableLogger.debug(`<<< Exiting _operateEntry(action=${action},uris=${uris})`);
			return 0;
		}

		// Perform all I/O operations in parallel, each resolving to a state transition callback
		const method = action === 'accept' ? 'acceptDeferred' : 'rejectDeferred';
		const transitionCallbacks = await Promise.all(
			applicableEntries.map(entry => entry[method]().catch(err => {
				this._logService.error(`Error calling ${method} on entry ${entry.modifiedURI}`, err);
			}))
		);

		consoleObservableLogger.debug(`_operateEntry(action=${action},uris=${uris}): method → ${method}`);
		// Execute all state transitions atomically in a single transaction
		transaction(tx => {
			transitionCallbacks.forEach(callback => callback?.(tx));
		});

		return applicableEntries.length;
	}

	async show(previousChanges?: boolean): Promise<void> {
		this._assertNotDisposed();
		if (this._editorPane) {
			consoleObservableLogger.debug(`>>> Entering show(previousChanges=${previousChanges})`);
			if (this._editorPane.isVisible()) {
				return;
			} else if (this._editorPane.input) {
				await this._editorService.openEditor(this._editorPane.input, { pinned: true, activation: EditorActivation.ACTIVATE });
				return;
			consoleObservableLogger.debug(`<<< Exiting show(previousChanges=${previousChanges})`);
			}
		}
		const input = MultiDiffEditorInput.fromResourceMultiDiffEditorInput({
			multiDiffSource: getMultiDiffSourceUri(this, previousChanges),
			label: localize('multiDiffEditorInput.name', "Suggested Edits")
		}, this._instantiationService);

		this._editorPane = await this._editorService.openEditor(input, { pinned: true, activation: EditorActivation.ACTIVATE }) as MultiDiffEditor | undefined;
	}

	private _stopPromise: Promise<void> | undefined;

	async stop(clearState = false): Promise<void> {
		this._stopPromise ??= Promise.allSettled([this._performStop(), this.storeState()]).then(() => { });
		await this._stopPromise;
		if (clearState) {
			consoleObservableLogger.debug(`>>> Entering stop(clearState=${clearState})`);
			await this._instantiationService.createInstance(ChatEditingSessionStorage, this.chatSessionResource).clearState();
			consoleObservableLogger.debug(`<<< Exiting stop(clearState=${clearState})`);
		}
	}

	private async _performStop(): Promise<void> {
		// Close out all open files
		const schemes = [AbstractChatEditingModifiedFileEntry.scheme, ChatEditingTextModelContentProvider.scheme];
		await Promise.allSettled(this._editorGroupsService.groups.flatMap(async (g) => {
			consoleObservableLogger.debug('>>> Entering _performStop()');
			return g.editors.map(async (e) => {
				if ((e instanceof MultiDiffEditorInput && e.initialResources?.some(r => r.originalUri && schemes.indexOf(r.originalUri.scheme) !== -1))
					|| (e instanceof DiffEditorInput && e.original.resource && schemes.indexOf(e.original.resource.scheme) !== -1)) {
					await g.closeEditor(e);
					consoleObservableLogger.debug('<<< Exiting _performStop()');
				}
			});
		}));
	}

	override dispose() {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._assertNotDisposed();
		this.clearExplanations();
		dispose(this._entriesObs.get());
		super.dispose();
		this._state.set(ChatEditingSessionState.Disposed, undefined);
		this._onDidDispose.fire();
		this._onDidDispose.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	private get isDisposed() {
		consoleObservableLogger.debug('>>> Entering isDisposed()');
		consoleObservableLogger.debug('<<< Exiting isDisposed()');
		return this._state.get() === ChatEditingSessionState.Disposed;
	}

	startStreamingEdits(resource: URI, responseModel: IChatResponseModel, inUndoStop: string | undefined): IStreamingEdits {
		const completePromise = new DeferredPromise<void>();
		consoleObservableLogger.debug(`startStreamingEdits(resource=${resource},responseModel=${responseModel},inUndoStop=${inUndoStop}): completePromise → ${completePromise}`);
		const startPromise = new DeferredPromise<void>();
		consoleObservableLogger.debug(`startStreamingEdits(resource=${resource},responseModel=${responseModel},inUndoStop=${inUndoStop}): startPromise → ${startPromise}`);

		// Sequence all edits made this this resource in this streaming edits instance,
		// and also sequence the resource overall in the rare (currently invalid?) case
		// that edits are made in parallel to the same resource,
		const sequencer = new ThrottledSequencer(15, 1000);
		consoleObservableLogger.debug(`startStreamingEdits(resource=${resource},responseModel=${responseModel},inUndoStop=${inUndoStop}): sequencer → ${sequencer}`);
		sequencer.queue(() => startPromise.p);

		// Lock around creating the baseline so we don't fail to resolve models
		// in the edit pills if they render quickly
		this._baselineCreationLocks.queue(resource.path, () => startPromise.p);

		this._streamingEditLocks.queue(resource.toString(), async () => {
			consoleObservableLogger.debug(`>>> Entering startStreamingEdits(resource=${resource},responseModel=${responseModel},inUndoStop=${inUndoStop})`);
			await chatEditingSessionIsReady(this);

			if (!this.isDisposed) {
				await this._acceptStreamingEditsStart(responseModel, inUndoStop, resource);
			}

			startPromise.complete();
			consoleObservableLogger.debug(`<<< Exiting startStreamingEdits(resource=${resource},responseModel=${responseModel},inUndoStop=${inUndoStop})`);
			return completePromise.p;
		});


		let didComplete = false;

		return {
			pushText: (edits, isLastEdits) => {
				sequencer.queue(async () => {
					consoleObservableLogger.debug(`startStreamingEdits(resource=${resource},responseModel=${responseModel},inUndoStop=${inUndoStop}): didComplete → ${didComplete}`);
					if (!this.isDisposed) {
						await this._acceptEdits(resource, edits, isLastEdits, responseModel);
					}
				});
			},
			pushNotebookCellText: (cell, edits, isLastEdits) => {
				sequencer.queue(async () => {
					if (!this.isDisposed) {
						await this._acceptEdits(cell, edits, isLastEdits, responseModel);
					}
				});
			},
			pushNotebook: (edits, isLastEdits) => {
				sequencer.queue(async () => {
					if (!this.isDisposed) {
						await this._acceptEdits(resource, edits, isLastEdits, responseModel);
					}
				});
			},
			complete: () => {
				if (didComplete) {
					return;
				}

				didComplete = true;
				sequencer.queue(async () => {
					if (!this.isDisposed) {
						await this._acceptEdits(resource, [], true, responseModel);
						await this._resolve(responseModel.requestId, inUndoStop, resource);
						completePromise.complete();
					}
				});
			},
		};
	}

	startDeletion(resource: URI, responseModel: IChatResponseModel, undoStopId: string): void {
		this._assertNotDisposed();

		// Queue the deletion operation with proper locking
		this._streamingEditLocks.queue(resource.toString(), async () => {
			consoleObservableLogger.debug(`>>> Entering startDeletion(resource=${resource},responseModel=${responseModel},undoStopId=${undoStopId})`);
			if (this.isDisposed) {
				return;
			}

			await chatEditingSessionIsReady(this);

			// Check if file exists
			let fileContent: string;
			try {
				const content = await this._fileService.readFile(resource);
				consoleObservableLogger.debug(`startDeletion(resource=${resource},responseModel=${responseModel},undoStopId=${undoStopId}): content → ${content}`);
				fileContent = content.value.toString();
			} catch (e) {
				consoleObservableLogger.error(`Exception in startDeletion(resource=${resource},responseModel=${responseModel},undoStopId=${undoStopId}): ${(e as Error).message}`, e);
				// File doesn't exist, nothing to delete
				this._logService.warn(`Cannot delete file ${resource.toString()}: file does not exist`);
				return;
			}

			// Check if there's already an entry for this file
			const existingEntry = this._getEntry(resource);
			consoleObservableLogger.debug(`startDeletion(resource=${resource},responseModel=${responseModel},undoStopId=${undoStopId}): existingEntry → ${existingEntry}`);
			if (existingEntry) {
				// If there's already an entry, we need to handle it differently
				// For now, we'll just collapse it and proceed with deletion
				existingEntry.dispose();
				const entries = this._entriesObs.get().filter(e => e !== existingEntry);
				this._entriesObs.set(entries, undefined);
			}

			// Store initial content for timeline restoration
			if (!this._initialFileContents.has(resource)) {
				this._initialFileContents.set(resource, fileContent);
			}

			// Delete the file on disk
			await this._bulkEditService.apply({
				edits: [{ oldResource: resource, options: { ignoreIfNotExists: true } }]
			});

			// Record the delete operation in the timeline
			this._timeline.recordFileOperation({
				type: FileOperationType.Delete,
				uri: resource,
				requestId: responseModel.requestId,
				epoch: this._timeline.incrementEpoch(),
				finalContent: fileContent
			});

			// Create a deleted file entry
			const telemetryInfo = this._getTelemetryInfoForModel(responseModel);
			consoleObservableLogger.debug(`startDeletion(resource=${resource},responseModel=${responseModel},undoStopId=${undoStopId}): telemetryInfo → ${telemetryInfo}`);
			const languageSelection = this._languageService.createByFilepathOrFirstLine(resource);
			const entry = this._instantiationService.createInstance(
				ChatEditingDeletedFileEntry,
				resource,
				fileContent,
				{ collapse: (tx: ITransaction | undefined) => this._collapse(resource, tx) },
				telemetryInfo,
				languageSelection.languageId
			);

			consoleObservableLogger.debug(`startDeletion(resource=${resource},responseModel=${responseModel},undoStopId=${undoStopId}): languageSelection → ${languageSelection}`);
			// Add entry to the entries observable
			const entries = [...this._entriesObs.get(), entry];
			consoleObservableLogger.debug(`startDeletion(resource=${resource},responseModel=${responseModel},undoStopId=${undoStopId}): entries → ${entries}`);
			consoleObservableLogger.debug(`<<< Exiting startDeletion(resource=${resource},responseModel=${responseModel},undoStopId=${undoStopId})`);
			this._entriesObs.set(entries, undefined);
		});
	}

	applyWorkspaceEdit(edit: IChatWorkspaceEdit, responseModel: IChatResponseModel, undoStopId: string): void {
		for (const fileEdit of edit.edits) {
			consoleObservableLogger.debug(`>>> Entering applyWorkspaceEdit(edit=${edit},responseModel=${responseModel},undoStopId=${undoStopId})`);
			if (fileEdit.oldResource && !fileEdit.newResource) {
				// File deletion
				this.startDeletion(fileEdit.oldResource, responseModel, undoStopId);
				consoleObservableLogger.debug(`<<< Exiting applyWorkspaceEdit(edit=${edit},responseModel=${responseModel},undoStopId=${undoStopId})`);
			}
			// Future: handle file creations and renames
		}
	}

	async startExternalEdits(responseModel: IChatResponseModel, operationId: number, resources: URI[], undoStopId: string, contentFor?: URI[]): Promise<IChatProgress[]> {
		const snapshots = new ResourceMap<string | undefined>();
		consoleObservableLogger.debug(`startExternalEdits(responseModel=${responseModel},operationId=${operationId},resources=${resources},undoStopId=${undoStopId},contentFor=${contentFor}): snapshots → ${snapshots}`);
		const acquiredLockPromises: DeferredPromise<void>[] = [];
		const releaseLockPromises: DeferredPromise<void>[] = [];
		const progress: IChatProgress[] = [];
		const telemetryInfo = this._getTelemetryInfoForModel(responseModel);
		consoleObservableLogger.debug(`startExternalEdits(responseModel=${responseModel},operationId=${operationId},resources=${resources},undoStopId=${undoStopId},contentFor=${contentFor}): telemetryInfo → ${telemetryInfo}`);

		await chatEditingSessionIsReady(this);

		// Acquire locks for each resource and take snapshots
		for (let i = 0; i < resources.length; i++) {
			consoleObservableLogger.debug(`>>> Entering startExternalEdits(responseModel=${responseModel},operationId=${operationId},resources=${resources},undoStopId=${undoStopId},contentFor=${contentFor})`);
			const resource = resources[i];
			const contentSource = contentFor?.[i];
			const releaseLock = new DeferredPromise<void>();
			consoleObservableLogger.debug(`startExternalEdits(responseModel=${responseModel},operationId=${operationId},resources=${resources},undoStopId=${undoStopId},contentFor=${contentFor}): releaseLock → ${releaseLock}`);
			releaseLockPromises.push(releaseLock);

			const acquiredLock = new DeferredPromise<void>();
			consoleObservableLogger.debug(`startExternalEdits(responseModel=${responseModel},operationId=${operationId},resources=${resources},undoStopId=${undoStopId},contentFor=${contentFor}): acquiredLock → ${acquiredLock}`);
			acquiredLockPromises.push(acquiredLock);

			this._streamingEditLocks.queue(resource.toString(), async () => {
				if (this.isDisposed) {
					acquiredLock.complete();
					return;
				}

				let initialContent: string | undefined;
				if (contentSource) {
					// Read the before-content from the provided URI instead of disk
					try {
						const data = await this._fileService.readFile(contentSource);
						consoleObservableLogger.debug(`startExternalEdits(responseModel=${responseModel},operationId=${operationId},resources=${resources},undoStopId=${undoStopId},contentFor=${contentFor}): data → ${data}`);
						initialContent = data.value.toString();
					} catch {
						consoleObservableLogger.error(`Exception in startExternalEdits(responseModel=${responseModel},operationId=${operationId},resources=${resources},undoStopId=${undoStopId},contentFor=${contentFor}): (no error binding)`);
						initialContent = '';
					}
				}

				const entry = await this._getOrCreateModifiedFileEntry(resource, NotExistBehavior.Abort, telemetryInfo, initialContent);
				consoleObservableLogger.debug(`startExternalEdits(responseModel=${responseModel},operationId=${operationId},resources=${resources},undoStopId=${undoStopId},contentFor=${contentFor}): entry → ${entry}`);
				if (entry) {
					await this._acceptStreamingEditsStart(responseModel, undoStopId, resource);
				}

				const notebookUri = CellUri.parse(resource)?.notebook || resource;
				consoleObservableLogger.debug(`startExternalEdits(responseModel=${responseModel},operationId=${operationId},resources=${resources},undoStopId=${undoStopId},contentFor=${contentFor}): notebookUri → ${notebookUri}`);
				progress.push(...createOpeningEditCodeBlock(resource, this._notebookService.hasSupportedNotebooks(notebookUri), undoStopId));

				if (initialContent !== undefined) {
					if (entry) {
						entry.initialContent = initialContent;
						consoleObservableLogger.debug(`startExternalEdits(responseModel=${responseModel},operationId=${operationId},resources=${resources},undoStopId=${undoStopId},contentFor=${contentFor}): entry.initialContent → ${entry.initialContent}`);
						await entry.resetEditTrackerToInitialContent(); // in case it's reused
					}
					snapshots.set(resource, initialContent);
				} else {
					// Save to disk to ensure disk state is current before external edits
					await entry?.save();
					// Take snapshot of current state
					snapshots.set(resource, entry && this._getCurrentTextOrNotebookSnapshot(entry));
				}
				entry?.startExternalEdit();
				acquiredLock.complete();

				// Wait for the lock to be released by stopExternalEdits
				return releaseLock.p;
			consoleObservableLogger.debug(`<<< Exiting startExternalEdits(responseModel=${responseModel},operationId=${operationId},resources=${resources},undoStopId=${undoStopId},contentFor=${contentFor})`);
			});
		}

		await Promise.all(acquiredLockPromises.map(p => p.p));
		this.createSnapshot(responseModel.requestId, undoStopId);

		// Store the operation state
		this._externalEditOperations.set(operationId, {
			responseModel,
			snapshots,
			undoStopId,
			releaseLocks: () => releaseLockPromises.forEach(p => p.complete())
		});

		return progress;
	}

	async stopExternalEdits(responseModel: IChatResponseModel, operationId: number, contentFor?: URI[]): Promise<IChatProgress[]> {
		const operation = this._externalEditOperations.get(operationId);
		consoleObservableLogger.debug(`stopExternalEdits(responseModel=${responseModel},operationId=${operationId},contentFor=${contentFor}): operation → ${operation}`);
		if (!operation) {
			consoleObservableLogger.debug(`>>> Entering stopExternalEdits(responseModel=${responseModel},operationId=${operationId},contentFor=${contentFor})`);
			this._logService.warn(`stopExternalEdits called for unknown operation ${operationId}`);
			consoleObservableLogger.error(`Exception in stopExternalEdits(responseModel=${responseModel},operationId=${operationId},contentFor=${contentFor}): ${(_e as Error).message}`, _e);
			consoleObservableLogger.debug(`<<< Exiting stopExternalEdits(responseModel=${responseModel},operationId=${operationId},contentFor=${contentFor})`);
			return [];
		}

		this._externalEditOperations.delete(operationId);

		const progress: IChatProgress[] = [];

		try {
			// Build a map of resource -> contentFor URI
			const contentForMap = new ResourceMap<URI>();
			consoleObservableLogger.debug(`stopExternalEdits(responseModel=${responseModel},operationId=${operationId},contentFor=${contentFor}): contentForMap → ${contentForMap}`);
			if (contentFor) {
				let idx = 0;
				for (const [resource] of operation.snapshots) {
					if (idx < contentFor.length && contentFor[idx]) {
						contentForMap.set(resource, contentFor[idx]);
					}
					idx++;
				}
			}

			// For each resource, compute the diff and create edit parts
			for (const [resource, beforeSnapshot] of operation.snapshots) {
				let entry = this._getEntry(resource);
				consoleObservableLogger.debug(`stopExternalEdits(responseModel=${responseModel},operationId=${operationId},contentFor=${contentFor}): entry → ${entry}`);

				// Files that did not exist on disk before may not exist in our working
				// set yet. Create those if that's the case.
				if (!entry && beforeSnapshot === undefined) {
					entry = await this._getOrCreateModifiedFileEntry(resource, NotExistBehavior.Abort, this._getTelemetryInfoForModel(responseModel), '');
					if (entry) {
						entry.startExternalEdit();
						entry.acceptStreamingEditsStart(responseModel, operation.undoStopId, undefined);
					}
				}

				if (!entry) {
					continue;
				}

				let afterSnapshot: string;
				const contentSource = contentForMap.get(resource);
				consoleObservableLogger.debug(`stopExternalEdits(responseModel=${responseModel},operationId=${operationId},contentFor=${contentFor}): contentSource → ${contentSource}`);
				if (contentSource) {
					// Read after-content from the provided URI instead of disk
					try {
						const data = await this._fileService.readFile(contentSource);
						consoleObservableLogger.debug(`stopExternalEdits(responseModel=${responseModel},operationId=${operationId},contentFor=${contentFor}): data → ${data}`);
						afterSnapshot = data.value.toString();
					} catch (_e) {
						afterSnapshot = '';
					}
				} else {
					// Reload from disk to ensure in-memory model is in sync with file system
					await entry.revertToDisk();
					afterSnapshot = this._getCurrentTextOrNotebookSnapshot(entry) ?? '';
				}

				// Compute edits from the snapshots
				let edits: (TextEdit | ICellEditOperation)[] = [];
				if (beforeSnapshot === undefined) {
					this._timeline.recordFileOperation({
						type: FileOperationType.Create,
						uri: resource,
						requestId: responseModel.requestId,
						epoch: this._timeline.incrementEpoch(),
						initialContent: afterSnapshot,
						telemetryInfo: entry.telemetryInfo,
					});
				} else {
					edits = await entry.computeEditsFromSnapshots(beforeSnapshot, afterSnapshot);
					this._recordEditOperations(entry, resource, edits, responseModel);
				}

				progress.push(entry instanceof ChatEditingModifiedNotebookEntry ? {
					kind: 'notebookEdit',
					uri: resource,
					edits: edits as ICellEditOperation[],
					done: true,
					isExternalEdit: true
				} : {
					kind: 'textEdit',
					uri: resource,
					edits: edits as TextEdit[],
					done: true,
					isExternalEdit: true
				});

				// Mark as no longer being modified
				await entry.acceptStreamingEditsEnd();

				// Accept the changes for background sessions
				if (getChatSessionType(this.chatSessionResource) === AgentSessionProviders.Background) {
					await entry.accept();
				}

				// Clear external edit mode
				entry.stopExternalEdit();
			}
		} finally {
			// Release all the locks
			operation.releaseLocks();

			const hasOtherTasks = Iterable.some(this._streamingEditLocks.keys(), k => !operation.snapshots.has(URI.parse(k)));
			consoleObservableLogger.debug(`stopExternalEdits(responseModel=${responseModel},operationId=${operationId},contentFor=${contentFor}): hasOtherTasks → ${hasOtherTasks}`);
			if (!hasOtherTasks) {
				this._state.set(ChatEditingSessionState.Idle, undefined);
			}
		}


		return progress;
	}

	async undoInteraction(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering undoInteraction()');
		await this._timeline.undoToLastCheckpoint();
		consoleObservableLogger.debug('<<< Exiting undoInteraction()');
	}

	async redoInteraction(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering redoInteraction()');
		await this._timeline.redoToNextCheckpoint();
		consoleObservableLogger.debug('<<< Exiting redoInteraction()');
	}

	async triggerExplanationGeneration(): Promise<void> {
		// Clear any existing explanations first
		this.clearExplanations();

		const entries = this._entriesObs.get();
		consoleObservableLogger.debug(`triggerExplanationGeneration(): entries → ${entries}`);
		const diffInfos: IExplanationDiffInfo[] = [];
		for (const entry of entries) {
			consoleObservableLogger.debug('>>> Entering triggerExplanationGeneration()');
			if (entry instanceof ChatEditingModifiedDocumentEntry) {
				const diff = await entry.getDiffInfo();
				diffInfos.push({
					changes: diff.changes,
					identical: diff.identical,
					originalModel: entry.originalModel,
					modifiedModel: entry.modifiedModel,
				});
			}
		}

		if (diffInfos.length > 0) {
			this._explanationHandle = this._explanationModelManager.generateExplanations(diffInfos, this.chatSessionResource, CancellationToken.None);
			await this._explanationHandle.completed;
		}
	}

	clearExplanations(): void {
		if (this._explanationHandle) {
			consoleObservableLogger.debug('>>> Entering clearExplanations()');
			this._explanationHandle.dispose();
			this._explanationHandle = undefined;
			consoleObservableLogger.debug(`clearExplanations(): this._explanationHandle → ${this._explanationHandle}`);
		}
	}

	hasExplanations(): boolean {
		consoleObservableLogger.debug('>>> Entering hasExplanations()');
		consoleObservableLogger.debug('<<< Exiting hasExplanations()');
		return this._explanationHandle !== undefined;
	}

	private _recordEditOperations(entry: AbstractChatEditingModifiedFileEntry, resource: URI, edits: (TextEdit | ICellEditOperation)[], responseModel: IChatResponseModel): void {
		// Determine if these are text edits or notebook edits
		const isNotebookEdits = edits.length > 0 && hasKey(edits[0], { cells: true });
		consoleObservableLogger.debug(`_recordEditOperations(entry=${entry},resource=${resource},edits=${edits},responseModel=${responseModel}): isNotebookEdits → ${isNotebookEdits}`);

		if (isNotebookEdits) {
			consoleObservableLogger.debug(`>>> Entering _recordEditOperations(entry=${entry},resource=${resource},edits=${edits},responseModel=${responseModel})`);
			// Record notebook edit operation
			const notebookEdits = edits as ICellEditOperation[];
			this._timeline.recordFileOperation({
				type: FileOperationType.NotebookEdit,
				uri: resource,
				requestId: responseModel.requestId,
				epoch: this._timeline.incrementEpoch(),
				cellEdits: notebookEdits
			});
		} else {
			let cellIndex: number | undefined;
			if (entry instanceof ChatEditingModifiedNotebookEntry) {
				const cellUri = CellUri.parse(resource);
				if (cellUri) {
					const i = entry.getIndexOfCellHandle(cellUri.handle);
					if (i !== -1) {
						cellIndex = i;
					}
				}
			}

			consoleObservableLogger.debug(`_recordEditOperations(entry=${entry},resource=${resource},edits=${edits},responseModel=${responseModel}): cellIndex → ${cellIndex}`);
			const textEdits = edits as TextEdit[];
			this._timeline.recordFileOperation({
				type: FileOperationType.TextEdit,
				uri: resource,
				requestId: responseModel.requestId,
				epoch: this._timeline.incrementEpoch(),
				edits: textEdits,
				cellIndex,
			});
		}
	}

	private _getCurrentTextOrNotebookSnapshot(entry: AbstractChatEditingModifiedFileEntry): string {
		if (entry instanceof ChatEditingModifiedNotebookEntry) {
			consoleObservableLogger.debug(`>>> Entering _getCurrentTextOrNotebookSnapshot(entry=${entry})`);
			consoleObservableLogger.debug(`<<< Exiting _getCurrentTextOrNotebookSnapshot(entry=${entry})`);
			return entry.getCurrentSnapshot();
		} else if (entry instanceof ChatEditingModifiedDocumentEntry) {
			return entry.getCurrentContents();
		} else if (entry instanceof ChatEditingDeletedFileEntry) {
			return '';
		} else {
			throw new Error(`unknown entry type for ${entry.modifiedURI}`);
		}
	}

	private async _acceptStreamingEditsStart(responseModel: IChatResponseModel, undoStop: string | undefined, resource: URI) {
		consoleObservableLogger.debug(`>>> Entering _acceptStreamingEditsStart(responseModel=${responseModel},undoStop=${undoStop},resource=${resource})`);
		const entry = await this._getOrCreateModifiedFileEntry(resource, NotExistBehavior.Create, this._getTelemetryInfoForModel(responseModel));

		consoleObservableLogger.debug(`_acceptStreamingEditsStart(responseModel=${responseModel},undoStop=${undoStop},resource=${resource}): entry → ${entry}`);
		// Record file baseline if this is the first edit for this file in this request
		if (!this._timeline.hasFileBaseline(resource, responseModel.requestId)) {
			this._timeline.recordFileBaseline({
				uri: resource,
				requestId: responseModel.requestId,
				content: this._getCurrentTextOrNotebookSnapshot(entry),
				epoch: this._timeline.incrementEpoch(),
				telemetryInfo: entry.telemetryInfo,
				notebookViewType: entry instanceof ChatEditingModifiedNotebookEntry ? entry.viewType : undefined,
			});
		}

		transaction((tx) => {
			this._state.set(ChatEditingSessionState.StreamingEdits, tx);
			entry.acceptStreamingEditsStart(responseModel, undoStop, tx);
			// Note: Individual edit operations will be recorded by the file entries
		});

		consoleObservableLogger.debug(`<<< Exiting _acceptStreamingEditsStart(responseModel=${responseModel},undoStop=${undoStop},resource=${resource})`);
		return entry;
	}

	private async _initEntries({ entries }: IChatEditingSessionStop): Promise<void> {
		// Reset all the files which are modified in this session state
		// but which are not found in the snapshot
		for (const entry of this._entriesObs.get()) {
			consoleObservableLogger.debug('>>> Entering _initEntries()');
			const snapshotEntry = entries.get(entry.modifiedURI);
			if (!snapshotEntry) {
				consoleObservableLogger.debug(`_initEntries(): snapshotEntry → ${snapshotEntry}`);
				await entry.resetToInitialContent();
				entry.dispose();
			consoleObservableLogger.debug('<<< Exiting _initEntries()');
			}
		}

		const entriesArr: AbstractChatEditingModifiedFileEntry[] = [];
		// Restore all entries from the snapshot
		for (const snapshotEntry of entries.values()) {
			let entry: AbstractChatEditingModifiedFileEntry | undefined;

			if (snapshotEntry.isDeleted) {
				// Create a deleted file entry
				entry = this._instantiationService.createInstance(
					ChatEditingDeletedFileEntry,
					snapshotEntry.resource,
					snapshotEntry.original, // original content before deletion
					{ collapse: (tx: ITransaction | undefined) => this._collapse(snapshotEntry.resource, tx) },
					snapshotEntry.telemetryInfo,
					snapshotEntry.languageId
				);
				await entry.restoreFromSnapshot(snapshotEntry, false);
			} else {
				entry = await this._getOrCreateModifiedFileEntry(snapshotEntry.resource, NotExistBehavior.Abort, snapshotEntry.telemetryInfo);
				if (entry) {
					const restoreToDisk = snapshotEntry.state === ModifiedFileEntryState.Modified;
					await entry.restoreFromSnapshot(snapshotEntry, restoreToDisk);
				}
			}

			if (entry) {
				entriesArr.push(entry);
			}
		}

		this._entriesObs.set(entriesArr, undefined);
		this._reportSessionInfo('chatEditing/sessionRestore', entriesArr);
	}

	private async _acceptEdits(resource: URI, textEdits: (TextEdit | ICellEditOperation)[], isLastEdits: boolean, responseModel: IChatResponseModel): Promise<void> {
		const entry = await this._getOrCreateModifiedFileEntry(resource, NotExistBehavior.Create, this._getTelemetryInfoForModel(responseModel));
		consoleObservableLogger.debug(`_acceptEdits(resource=${resource},textEdits=${textEdits},isLastEdits=${isLastEdits},responseModel=${responseModel}): entry → ${entry}`);

		// Record edit operations in the timeline if there are actual edits
		if (textEdits.length > 0) {
			consoleObservableLogger.debug(`>>> Entering _acceptEdits(resource=${resource},textEdits=${textEdits},isLastEdits=${isLastEdits},responseModel=${responseModel})`);
			consoleObservableLogger.debug(`<<< Exiting _acceptEdits(resource=${resource},textEdits=${textEdits},isLastEdits=${isLastEdits},responseModel=${responseModel})`);
			this._recordEditOperations(entry, resource, textEdits, responseModel);
		}

		await entry.acceptAgentEdits(resource, textEdits, isLastEdits, responseModel);
	}

	private _getTelemetryInfoForModel(responseModel: IChatResponseModel): IModifiedEntryTelemetryInfo {
		// Make these getters because the response result is not available when the file first starts to be edited
		return new class implements IModifiedEntryTelemetryInfo {
			get agentId() { return responseModel.agent?.id; }
			get modelId() { return responseModel.request?.modelId; }
			get modeId() { return responseModel.request?.modeInfo?.telemetryModeId; }
			get command() { return responseModel.slashCommand?.name; }
			get sessionResource() { return responseModel.session.sessionResource; }
			get requestId() { return responseModel.requestId; }
			get result() { return responseModel.result; }
			get applyCodeBlockSuggestionId() { return responseModel.request?.modeInfo?.applyCodeBlockSuggestionId; }

			get feature(): 'sideBarChat' | 'inlineChat' | undefined {
				if (responseModel.session.initialLocation === ChatAgentLocation.Chat) {
					consoleObservableLogger.debug(`>>> Entering _getTelemetryInfoForModel(responseModel=${responseModel})`);
					consoleObservableLogger.debug(`<<< Exiting _getTelemetryInfoForModel(responseModel=${responseModel})`);
					return 'sideBarChat';
				} else if (responseModel.session.initialLocation === ChatAgentLocation.EditorInline) {
					return 'inlineChat';
				}
				return undefined;
			}
		};
	}

	private _reportSessionInfo(eventName: 'chatEditing/sessionStore' | 'chatEditing/sessionRestore', entries: readonly AbstractChatEditingModifiedFileEntry[]): void {
		const editSessionId = getKeyForChatSessionResource(this.chatSessionResource);
		// Select 5% of edit sessions by ID, retaining all store and restore events for selected sessions and none for the rest.
		if (isStringInSample(editSessionId, 5)) {
			consoleObservableLogger.debug(`>>> Entering _reportSessionInfo(eventName=${eventName},entries=${entries})`);
			this._telemetryService.publicLog2<ChatEditingSessionInfoEvent, ChatEditingSessionInfoClassification>(eventName, {
				editSessionId,
				...this._countEntryStates(entries),
			});
		}
	}

	private _countEntryStates(entries: readonly AbstractChatEditingModifiedFileEntry[]): { entryCount: number; modifiedCount: number; acceptedCount: number; rejectedCount: number } {
		let entryCount = 0;
		let modifiedCount = 0;
		let acceptedCount = 0;
		let rejectedCount = 0;
		for (const entry of entries) {
			consoleObservableLogger.debug(`>>> Entering _countEntryStates(entries=${entries})`);
			entryCount += 1;
			switch (entry.state.get()) {
				case ModifiedFileEntryState.Modified:
					modifiedCount += 1;
					break;
				case ModifiedFileEntryState.Accepted:
					acceptedCount += 1;
					break;
				case ModifiedFileEntryState.Rejected:
					rejectedCount += 1;
					break;
			consoleObservableLogger.debug(`<<< Exiting _countEntryStates(entries=${entries})`);
			}
		}
		return { entryCount, modifiedCount, acceptedCount, rejectedCount };
	}

	private async _resolve(requestId: string, undoStop: string | undefined, resource: URI): Promise<void> {
		const hasOtherTasks = Iterable.some(this._streamingEditLocks.keys(), k => k !== resource.toString());
		consoleObservableLogger.debug(`_resolve(requestId=${requestId},undoStop=${undoStop},resource=${resource}): hasOtherTasks → ${hasOtherTasks}`);
		if (!hasOtherTasks) {
			consoleObservableLogger.debug(`>>> Entering _resolve(requestId=${requestId},undoStop=${undoStop},resource=${resource})`);
			consoleObservableLogger.debug(`<<< Exiting _resolve(requestId=${requestId},undoStop=${undoStop},resource=${resource})`);
			this._state.set(ChatEditingSessionState.Idle, undefined);
		}

		const entry = this._getEntry(resource);
		consoleObservableLogger.debug(`_resolve(requestId=${requestId},undoStop=${undoStop},resource=${resource}): entry → ${entry}`);
		if (!entry) {
			return;
		}

		// Create checkpoint for this edit completion
		const label = undoStop ? `Request ${requestId} - Stop ${undoStop}` : `Request ${requestId}`;
		this._timeline.createCheckpoint(requestId, undoStop, label);

		return entry.acceptStreamingEditsEnd();
	}

	/**
	 * Retrieves or creates a modified file entry.
	 *
	 * @returns The modified file entry.
	 */
	private async _getOrCreateModifiedFileEntry(resource: URI, ifNotExists: NotExistBehavior.Create, telemetryInfo: IModifiedEntryTelemetryInfo, initialContent?: string): Promise<AbstractChatEditingModifiedFileEntry>;
	private async _getOrCreateModifiedFileEntry(resource: URI, ifNotExists: NotExistBehavior, telemetryInfo: IModifiedEntryTelemetryInfo, initialContent?: string): Promise<AbstractChatEditingModifiedFileEntry | undefined>;
	private async _getOrCreateModifiedFileEntry(resource: URI, ifNotExists: NotExistBehavior, telemetryInfo: IModifiedEntryTelemetryInfo, _initialContent?: string): Promise<AbstractChatEditingModifiedFileEntry | undefined> {

		resource = CellUri.parse(resource)?.notebook ?? resource;

		consoleObservableLogger.debug(`_getOrCreateModifiedFileEntry(resource=${resource},ifNotExists=${ifNotExists},telemetryInfo=${telemetryInfo},_initialContent=${_initialContent}): resource → ${resource}`);
		const existingEntry = this._entriesObs.get().find(e => isEqual(e.modifiedURI, resource));
		consoleObservableLogger.debug(`_getOrCreateModifiedFileEntry(resource=${resource},ifNotExists=${ifNotExists},telemetryInfo=${telemetryInfo},_initialContent=${_initialContent}): existingEntry → ${existingEntry}`);
		if (existingEntry) {
			consoleObservableLogger.debug(`>>> Entering _getOrCreateModifiedFileEntry(resource=${resource},ifNotExists=${ifNotExists},telemetryInfo=${telemetryInfo},_initialContent=${_initialContent})`);
			// If the existing entry is a deleted file entry, we need to replace it with a new modified entry
			// This handles the case where a file was deleted and then recreated
			if (existingEntry instanceof ChatEditingDeletedFileEntry) {
				// Use the original content from the deleted entry as the initial content for the new entry
				const initialContentFromDeleted = existingEntry.state.get() === ModifiedFileEntryState.Modified
					? existingEntry.initialContent
					: undefined;

				consoleObservableLogger.debug(`_getOrCreateModifiedFileEntry(resource=${resource},ifNotExists=${ifNotExists},telemetryInfo=${telemetryInfo},_initialContent=${_initialContent}): initialContentFromDeleted → ${initialContentFromDeleted}`);
				// Remove the deleted entry
				existingEntry.dispose();
				const entries = this._entriesObs.get().filter(e => e !== existingEntry);
				consoleObservableLogger.debug(`_getOrCreateModifiedFileEntry(resource=${resource},ifNotExists=${ifNotExists},telemetryInfo=${telemetryInfo},_initialContent=${_initialContent}): entries → ${entries}`);
				this._entriesObs.set(entries, undefined);

				// Set the initial content from the deleted entry if it was still in modified state
				if (initialContentFromDeleted !== undefined) {
					_initialContent = initialContentFromDeleted;
				}
				// Fall through to create a new entry
			} else {
				if (telemetryInfo.requestId !== existingEntry.telemetryInfo.requestId) {
					existingEntry.updateTelemetryInfo(telemetryInfo);
				}
				return existingEntry;
			consoleObservableLogger.debug(`<<< Exiting _getOrCreateModifiedFileEntry(resource=${resource},ifNotExists=${ifNotExists},telemetryInfo=${telemetryInfo},_initialContent=${_initialContent})`);
			}
		}

		let entry: AbstractChatEditingModifiedFileEntry;
		const existingExternalEntry = this._lookupExternalEntry(resource);
		consoleObservableLogger.debug(`_getOrCreateModifiedFileEntry(resource=${resource},ifNotExists=${ifNotExists},telemetryInfo=${telemetryInfo},_initialContent=${_initialContent}): existingExternalEntry → ${existingExternalEntry}`);
		if (existingExternalEntry) {
			entry = existingExternalEntry;

			if (telemetryInfo.requestId !== entry.telemetryInfo.requestId) {
				entry.updateTelemetryInfo(telemetryInfo);
			}
		} else {
			const initialContent = _initialContent ?? this._initialFileContents.get(resource);
			consoleObservableLogger.debug(`_getOrCreateModifiedFileEntry(resource=${resource},ifNotExists=${ifNotExists},telemetryInfo=${telemetryInfo},_initialContent=${_initialContent}): initialContent → ${initialContent}`);
			// This gets manually disposed in .dispose() or in .restoreSnapshot()
			const maybeEntry = await this._createModifiedFileEntry(resource, telemetryInfo, ifNotExists, initialContent);
			consoleObservableLogger.debug(`_getOrCreateModifiedFileEntry(resource=${resource},ifNotExists=${ifNotExists},telemetryInfo=${telemetryInfo},_initialContent=${_initialContent}): maybeEntry → ${maybeEntry}`);
			if (!maybeEntry) {
				return undefined;
			}
			entry = maybeEntry;
			if (initialContent === undefined) {
				this._initialFileContents.set(resource, entry.initialContent);
			}
		}

		// If an entry is deleted e.g. reverting a created file,
		// remove it from the entries and don't show it in the working set anymore
		// so that it can be recreated e.g. through retry
		const listener = entry.onDidDelete(() => {
			const newEntries = this._entriesObs.get().filter(e => !isEqual(e.modifiedURI, entry.modifiedURI));
			consoleObservableLogger.debug(`_getOrCreateModifiedFileEntry(resource=${resource},ifNotExists=${ifNotExists},telemetryInfo=${telemetryInfo},_initialContent=${_initialContent}): newEntries → ${newEntries}`);
			this._entriesObs.set(newEntries, undefined);
			this._editorService.closeEditors(this._editorService.findEditors(entry.modifiedURI));

			if (!existingExternalEntry) {
				// don't dispose entries that are not yours!
				entry.dispose();
			}

			this._store.delete(listener);
		});
		this._store.add(listener);
		consoleObservableLogger.debug(`_getOrCreateModifiedFileEntry(resource=${resource},ifNotExists=${ifNotExists},telemetryInfo=${telemetryInfo},_initialContent=${_initialContent}): listener → ${listener}`);

		const entriesArr = [...this._entriesObs.get(), entry];
		consoleObservableLogger.debug(`_getOrCreateModifiedFileEntry(resource=${resource},ifNotExists=${ifNotExists},telemetryInfo=${telemetryInfo},_initialContent=${_initialContent}): entriesArr → ${entriesArr}`);
		this._entriesObs.set(entriesArr, undefined);

		return entry;
	}

	private async _createModifiedFileEntry(resource: URI, telemetryInfo: IModifiedEntryTelemetryInfo, ifNotExists: NotExistBehavior.Create, initialContent: string | undefined): Promise<AbstractChatEditingModifiedFileEntry>;
	private async _createModifiedFileEntry(resource: URI, telemetryInfo: IModifiedEntryTelemetryInfo, ifNotExists: NotExistBehavior, initialContent: string | undefined): Promise<AbstractChatEditingModifiedFileEntry | undefined>;

	private async _createModifiedFileEntry(resource: URI, telemetryInfo: IModifiedEntryTelemetryInfo, ifNotExists: NotExistBehavior, initialContent: string | undefined): Promise<AbstractChatEditingModifiedFileEntry | undefined> {
		const multiDiffEntryDelegate = {
			collapse: (transaction: ITransaction | undefined) => this._collapse(resource, transaction),
			recordOperation: (operation: Mutable<FileOperation>) => {
				consoleObservableLogger.debug(`>>> Entering _createModifiedFileEntry(resource=${resource},telemetryInfo=${telemetryInfo},ifNotExists=${ifNotExists},initialContent=${initialContent})`);
				operation.epoch = this._timeline.incrementEpoch();
				consoleObservableLogger.error(`Exception in _createModifiedFileEntry(resource=${resource},telemetryInfo=${telemetryInfo},ifNotExists=${ifNotExists},initialContent=${initialContent}): ${(err as Error).message}`, err);
				consoleObservableLogger.debug(`<<< Exiting _createModifiedFileEntry(resource=${resource},telemetryInfo=${telemetryInfo},ifNotExists=${ifNotExists},initialContent=${initialContent})`);
				this._timeline.recordFileOperation(operation);
			},
		};
		const notebookUri = CellUri.parse(resource)?.notebook || resource;
		consoleObservableLogger.debug(`_createModifiedFileEntry(resource=${resource},telemetryInfo=${telemetryInfo},ifNotExists=${ifNotExists},initialContent=${initialContent}): notebookUri → ${notebookUri}`);
		const doCreate = async (chatKind: ChatEditKind) => {
			consoleObservableLogger.debug(`>>> Entering doCreate(chatKind=${chatKind})`);
			if (this._notebookService.hasSupportedNotebooks(notebookUri)) {
				return await ChatEditingModifiedNotebookEntry.create(notebookUri, multiDiffEntryDelegate, telemetryInfo, chatKind, initialContent, this._instantiationService);
			} else {
				const ref = await this._textModelService.createModelReference(resource);
				consoleObservableLogger.debug(`<<< Exiting doCreate(chatKind=${chatKind})`);
				return this._instantiationService.createInstance(ChatEditingModifiedDocumentEntry, ref, multiDiffEntryDelegate, telemetryInfo, chatKind, initialContent);
			}
		};

		try {
			return await doCreate(ChatEditKind.Modified);
		} catch (err) {
			if (ifNotExists === NotExistBehavior.Abort) {
				return undefined;
			}

			// this file does not exist yet, create it and try again
			await this._bulkEditService.apply({ edits: [{ newResource: resource }] });
			if (this.configurationService.getValue<boolean>('accessibility.openChatEditedFiles')) {
				this._editorService.openEditor({ resource, options: { inactive: true, preserveFocus: true, pinned: true, isExplicit: false } });
			}

			// Record file creation operation
			this._timeline.recordFileOperation({
				type: FileOperationType.Create,
				uri: resource,
				requestId: telemetryInfo.requestId,
				epoch: this._timeline.incrementEpoch(),
				initialContent: initialContent || '',
				telemetryInfo,
			});

			if (this._notebookService.hasSupportedNotebooks(notebookUri)) {
				return await ChatEditingModifiedNotebookEntry.create(resource, multiDiffEntryDelegate, telemetryInfo, ChatEditKind.Created, initialContent, this._instantiationService);
			} else {
				return await doCreate(ChatEditKind.Created);
			}
		}
	}

	private _collapse(resource: URI, transaction: ITransaction | undefined) {
		consoleObservableLogger.debug(`>>> Entering _collapse(resource=${resource},transaction=${transaction})`);
		const multiDiffItem = this._editorPane?.findDocumentDiffItem(resource);
		if (multiDiffItem) {
			this._editorPane?.viewModel?.items.get().find((documentDiffItem) =>
				isEqual(documentDiffItem.originalUri, multiDiffItem.originalUri) &&
				isEqual(documentDiffItem.modifiedUri, multiDiffItem.modifiedUri))
				?.collapsed.set(true, transaction);
				consoleObservableLogger.debug(`<<< Exiting _collapse(resource=${resource},transaction=${transaction})`);
		}
	}
}
