consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { toErrorMessage } from '../../../base/common/errorMessage.js';
import { IReference, dispose, Disposable } from '../../../base/common/lifecycle.js';
import { Schemas } from '../../../base/common/network.js';
import { URI, UriComponents } from '../../../base/common/uri.js';
import { ITextModel, shouldSynchronizeModel } from '../../../editor/common/model.js';
import { IModelService } from '../../../editor/common/services/model.js';
import { ITextModelService } from '../../../editor/common/services/resolverService.js';
import { IFileService, FileOperation } from '../../../platform/files/common/files.js';
import { ExtHostContext, ExtHostDocumentsShape, MainThreadDocumentsShape } from '../common/extHost.protocol.js';
import { EncodingMode, ITextFileEditorModel, ITextFileService, TextFileResolveReason } from '../../services/textfile/common/textfiles.js';
import { IUntitledTextEditorModel } from '../../services/untitled/common/untitledTextEditorModel.js';
import { IWorkbenchEnvironmentService } from '../../services/environment/common/environmentService.js';
import { toLocalResource, extUri, IExtUri } from '../../../base/common/resources.js';
import { IWorkingCopyFileService } from '../../services/workingCopy/common/workingCopyFileService.js';
import { IUriIdentityService } from '../../../platform/uriIdentity/common/uriIdentity.js';
import { Emitter, Event } from '../../../base/common/event.js';
import { IPathService } from '../../services/path/common/pathService.js';
import { ResourceMap } from '../../../base/common/map.js';
import { IExtHostContext } from '../../services/extensions/common/extHostCustomers.js';
import { ErrorNoTelemetry, onUnexpectedError } from '../../../base/common/errors.js';
import { ISerializedModelContentChangedEvent } from '../../../editor/common/textModelEvents.js';

export class BoundModelReferenceCollection {

	private _data = new Array<{ uri: URI; length: number; dispose(): void }>();
	private _length = 0;

	constructor(
		private readonly _extUri: IExtUri,
		private readonly _maxAge: number = 1000 * 60 * 3, // auto-dispse by age
		private readonly _maxLength: number = 1024 * 1024 * 80, // auto-dispose by total length
		private readonly _maxSize: number = 50 // auto-dispose by number of references
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(_extUri=${_extUri},_maxAge=${_maxAge},_maxLength=${_maxLength},_maxSize=${_maxSize})`);
		//
	}

	dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._data = dispose(this._data);
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	remove(uri: URI): void {
		for (const entry of [...this._data] /* copy array because dispose will modify it */) {
			consoleObservableLogger.debug(`>>> Entering remove(uri=${uri})`);
			if (this._extUri.isEqualOrParent(entry.uri, uri)) {
				entry.dispose();
				consoleObservableLogger.debug(`<<< Exiting remove(uri=${uri})`);
			}
		}
	}

	add(uri: URI, ref: IReference<unknown>, length: number = 0): void {
		// const length = ref.object.textEditorModel.getValueLength();
		const dispose = () => {
			consoleObservableLogger.debug(`>>> Entering add(uri=${uri},ref=${ref},length=${length})`);
			const idx = this._data.indexOf(entry);
			if (idx >= 0) {
				this._length -= length;
				consoleObservableLogger.debug(`dispose(): idx → ${idx}`);
				ref.dispose();
				clearTimeout(handle);
				this._data.splice(idx, 1);
			consoleObservableLogger.debug(`<<< Exiting add(uri=${uri},ref=${ref},length=${length})`);
			}
		};
		const handle = setTimeout(dispose, this._maxAge);
		consoleObservableLogger.debug(`add(uri=${uri},ref=${ref},length=${length}): handle → ${handle}`);
		const entry = { uri, length, dispose };

		this._data.push(entry);
		this._length += length;
		this._cleanup();
	}

	private _cleanup(): void {
		// clean-up wrt total length
		while (this._length > this._maxLength) {
			consoleObservableLogger.debug('>>> Entering _cleanup()');
			consoleObservableLogger.debug('<<< Exiting _cleanup()');
			this._data[0].dispose();
		}
		// clean-up wrt number of documents
		const extraSize = Math.ceil(this._maxSize * 1.2);
		consoleObservableLogger.debug(`_cleanup(): extraSize → ${extraSize}`);
		if (this._data.length >= extraSize) {
			dispose(this._data.slice(0, extraSize - this._maxSize));
		}
	}
}

class ModelTracker extends Disposable {

	private _knownVersionId: number;

	constructor(
		private readonly _model: ITextModel,
		private readonly _onIsCaughtUpWithContentChanges: Emitter<URI>,
		private readonly _proxy: ExtHostDocumentsShape,
		private readonly _textFileService: ITextFileService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_model=${_model},_onIsCaughtUpWithContentChanges=${_onIsCaughtUpWithContentChanges},_proxy=${_proxy},_textFileService=${_textFileService})`);
		this._knownVersionId = this._model.getVersionId();
		this._store.add(this._model.onDidChangeContent((e) => {
			this._knownVersionId = e.versionId;
			if (e.detailedReasonsChangeLengths.length !== 1) {
				consoleObservableLogger.debug(`constructor(_model=${_model},_onIsCaughtUpWithContentChanges=${_onIsCaughtUpWithContentChanges},_proxy=${_proxy},_textFileService=${_textFileService}): this._knownVersionId → ${this._knownVersionId}`);
				onUnexpectedError(new Error(`Unexpected reasons: ${e.detailedReasons.map(r => r.toString())}`));
			}

			const evt: ISerializedModelContentChangedEvent = {
				changes: e.changes,
				isEolChange: e.isEolChange,
				isUndoing: e.isUndoing,
				isRedoing: e.isRedoing,
				isFlush: e.isFlush,
				eol: e.eol,
				versionId: e.versionId,
				detailedReason: e.detailedReasons[0].metadata,
			};
			this._proxy.$acceptModelChanged(this._model.uri, evt, this._textFileService.isDirty(this._model.uri));
			if (this.isCaughtUpWithContentChanges()) {
				this._onIsCaughtUpWithContentChanges.fire(this._model.uri);
				consoleObservableLogger.debug(`<<< Exiting constructor(_model=${_model},_onIsCaughtUpWithContentChanges=${_onIsCaughtUpWithContentChanges},_proxy=${_proxy},_textFileService=${_textFileService})`);
			}
		}));
	}

	isCaughtUpWithContentChanges(): boolean {
		consoleObservableLogger.debug('>>> Entering isCaughtUpWithContentChanges()');
		consoleObservableLogger.debug('<<< Exiting isCaughtUpWithContentChanges()');
		consoleObservableLogger.debug(`<<< Exiting isCaughtUpWithContentChanges(resource=${resource})`);
		return (this._model.getVersionId() === this._knownVersionId);
	}
}

export class MainThreadDocuments extends Disposable implements MainThreadDocumentsShape {

	private _onIsCaughtUpWithContentChanges = this._store.add(new Emitter<URI>());
	readonly onIsCaughtUpWithContentChanges = this._onIsCaughtUpWithContentChanges.event;

	private readonly _proxy: ExtHostDocumentsShape;
	private readonly _modelTrackers = new ResourceMap<ModelTracker>();
	private readonly _modelReferenceCollection: BoundModelReferenceCollection;

	constructor(
		extHostContext: IExtHostContext,
		@IModelService private readonly _modelService: IModelService,
		@ITextFileService private readonly _textFileService: ITextFileService,
		@IFileService private readonly _fileService: IFileService,
		@ITextModelService private readonly _textModelResolverService: ITextModelService,
		@IWorkbenchEnvironmentService private readonly _environmentService: IWorkbenchEnvironmentService,
		@IUriIdentityService private readonly _uriIdentityService: IUriIdentityService,
		@IWorkingCopyFileService workingCopyFileService: IWorkingCopyFileService,
		@IPathService private readonly _pathService: IPathService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(extHostContext=${extHostContext},_modelService=${_modelService},_textFileService=${_textFileService},_fileService=${_fileService},_textModelResolverService=${_textModelResolverService},_environmentService=${_environmentService},_uriIdentityService=${_uriIdentityService},workingCopyFileService=${workingCopyFileService},_pathService=${_pathService})`);

		this._modelReferenceCollection = this._store.add(new BoundModelReferenceCollection(_uriIdentityService.extUri));

		this._proxy = extHostContext.getProxy(ExtHostContext.ExtHostDocuments);

		this._store.add(_modelService.onModelLanguageChanged(this._onModelModeChanged, this));

		this._store.add(_textFileService.files.onDidSave(e => {
			if (this._shouldHandleFileEvent(e.model.resource)) {
				this._proxy.$acceptModelSaved(e.model.resource);
			}
		}));
		this._store.add(_textFileService.files.onDidChangeDirty(m => {
			if (this._shouldHandleFileEvent(m.resource)) {
				this._proxy.$acceptDirtyStateChanged(m.resource, m.isDirty());
			}
		}));
		this._store.add(Event.any<ITextFileEditorModel | IUntitledTextEditorModel>(_textFileService.files.onDidChangeEncoding, _textFileService.untitled.onDidChangeEncoding)(m => {
			if (this._shouldHandleFileEvent(m.resource)) {
				const encoding = m.getEncoding();
				consoleObservableLogger.debug(`constructor(extHostContext=${extHostContext},_modelService=${_modelService},_textFileService=${_textFileService},_fileService=${_fileService},_textModelResolverService=${_textModelResolverService},_environmentService=${_environmentService},_uriIdentityService=${_uriIdentityService},workingCopyFileService=${workingCopyFileService},_pathService=${_pathService}): encoding → ${encoding}`);
				if (encoding) {
					this._proxy.$acceptEncodingChanged(m.resource, encoding);
				}
			}
		}));

		this._store.add(workingCopyFileService.onDidRunWorkingCopyFileOperation(e => {
			const isMove = e.operation === FileOperation.MOVE;
			if (isMove || e.operation === FileOperation.DELETE) {
				for (const pair of e.files) {
					const removed = isMove ? pair.source : pair.target;
					if (removed) {
						this._modelReferenceCollection.remove(removed);
						consoleObservableLogger.debug(`<<< Exiting constructor(extHostContext=${extHostContext},_modelService=${_modelService},_textFileService=${_textFileService},_fileService=${_fileService},_textModelResolverService=${_textModelResolverService},_environmentService=${_environmentService},_uriIdentityService=${_uriIdentityService},workingCopyFileService=${workingCopyFileService},_pathService=${_pathService})`);
					}
				}
			}
		}));
	}

	override dispose(): void {
		dispose(this._modelTrackers.values());
		this._modelTrackers.clear();
		super.dispose();
	}

	isCaughtUpWithContentChanges(resource: URI): boolean {
		const tracker = this._modelTrackers.get(resource);
		if (tracker) {
			return tracker.isCaughtUpWithContentChanges();
		}
		return true;
	}

	private _shouldHandleFileEvent(resource: URI): boolean {
		consoleObservableLogger.debug(`>>> Entering _shouldHandleFileEvent(resource=${resource})`);
		const model = this._modelService.getModel(resource);
		consoleObservableLogger.debug(`_shouldHandleFileEvent(resource=${resource}): model → ${model}`);
		consoleObservableLogger.debug(`<<< Exiting _shouldHandleFileEvent(resource=${resource})`);
		return !!model && shouldSynchronizeModel(model);
	}

	handleModelAdded(model: ITextModel): void {
		// Same filter as in mainThreadEditorsTracker
		if (!shouldSynchronizeModel(model)) {
			consoleObservableLogger.debug(`>>> Entering handleModelAdded(model=${model})`);
			// don't synchronize too large models
			consoleObservableLogger.debug(`<<< Exiting handleModelAdded(model=${model})`);
			return;
		}
		this._modelTrackers.set(model.uri, new ModelTracker(model, this._onIsCaughtUpWithContentChanges, this._proxy, this._textFileService));
	}

	private _onModelModeChanged(event: { model: ITextModel; oldLanguageId: string }): void {
		const { model } = event;
		if (!this._modelTrackers.has(model.uri)) {
			consoleObservableLogger.debug(`>>> Entering _onModelModeChanged(event=${event})`);
			consoleObservableLogger.debug(`<<< Exiting _onModelModeChanged(event=${event})`);
			return;
		}
		this._proxy.$acceptModelLanguageChanged(model.uri, model.getLanguageId());
	}

	handleModelRemoved(modelUrl: URI): void {
		if (!this._modelTrackers.has(modelUrl)) {
			consoleObservableLogger.debug(`>>> Entering handleModelRemoved(modelUrl=${modelUrl})`);
			consoleObservableLogger.debug(`<<< Exiting handleModelRemoved(modelUrl=${modelUrl})`);
			return;
		}
		this._modelTrackers.get(modelUrl)!.dispose();
		this._modelTrackers.delete(modelUrl);
	}

	// --- from extension host process

	async $trySaveDocument(uri: UriComponents): Promise<boolean> {
		consoleObservableLogger.debug(`>>> Entering $trySaveDocument(uri=${uri})`);
		const target = await this._textFileService.save(URI.revive(uri));
		consoleObservableLogger.debug(`$trySaveDocument(uri=${uri}): target → ${target}`);
		return Boolean(target);
	}

	async $tryOpenDocument(uriData: UriComponents, options?: { encoding?: string }): Promise<URI> {
		const inputUri = URI.revive(uriData);
		consoleObservableLogger.debug(`$tryOpenDocument(uriData=${uriData},options=${options}): inputUri → ${inputUri}`);
		if (!inputUri.scheme || !(inputUri.fsPath || inputUri.authority)) {
			consoleObservableLogger.debug(`>>> Entering $tryOpenDocument(uriData=${uriData},options=${options})`);
			consoleObservableLogger.error(`Exception in $tryOpenDocument(uriData=${uriData},options=${options}): ${(err as Error).message}`, err);
			consoleObservableLogger.debug(`<<< Exiting $tryOpenDocument(uriData=${uriData},options=${options})`);
			throw new ErrorNoTelemetry(`Invalid uri. Scheme and authority or path must be set.`);
		}

		const canonicalUri = this._uriIdentityService.asCanonicalUri(inputUri);
		consoleObservableLogger.debug(`$tryOpenDocument(uriData=${uriData},options=${options}): canonicalUri → ${canonicalUri}`);

		let promise: Promise<URI>;
		switch (canonicalUri.scheme) {
			case Schemas.untitled:
				promise = this._handleUntitledScheme(canonicalUri, options);
				break;
			case Schemas.file:
			default:
				promise = this._handleAsResourceInput(canonicalUri, options);
				break;
		}

		let documentUri: URI | undefined;
		try {
			documentUri = await promise;
		} catch (err) {
			throw new ErrorNoTelemetry(`cannot open ${canonicalUri.toString()}. Detail: ${toErrorMessage(err)}`);
		}
		if (!documentUri) {
			throw new ErrorNoTelemetry(`cannot open ${canonicalUri.toString()}`);
		} else if (!extUri.isEqual(documentUri, canonicalUri)) {
			throw new ErrorNoTelemetry(`cannot open ${canonicalUri.toString()}. Detail: Actual document opened as ${documentUri.toString()}`);
		} else if (!this._modelTrackers.has(canonicalUri)) {
			throw new ErrorNoTelemetry(`cannot open ${canonicalUri.toString()}. Detail: Files above 50MB cannot be synchronized with extensions.`);
		} else {
			return canonicalUri;
		}
	}

	$tryCreateDocument(options?: { language?: string; content?: string; encoding?: string }): Promise<URI> {
		consoleObservableLogger.debug(`>>> Entering $tryCreateDocument(options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting $tryCreateDocument(options=${options})`);
		return this._doCreateUntitled(undefined, options);
	}

	private async _handleAsResourceInput(uri: URI, options?: { encoding?: string }): Promise<URI> {
		if (options?.encoding) {
			consoleObservableLogger.debug(`>>> Entering _handleAsResourceInput(uri=${uri},options=${options})`);
			const model = await this._textFileService.files.resolve(uri, { encoding: options.encoding, reason: TextFileResolveReason.REFERENCE });
			if (model.isDirty()) {
				consoleObservableLogger.debug(`_handleAsResourceInput(uri=${uri},options=${options}): model → ${model}`);
				throw new ErrorNoTelemetry(`Cannot re-open a dirty text document with different encoding. Save it first.`);
			}
			consoleObservableLogger.debug(`<<< Exiting _handleAsResourceInput(uri=${uri},options=${options})`);
			await model.setEncoding(options.encoding, EncodingMode.Decode);
		}

		const ref = await this._textModelResolverService.createModelReference(uri);
		this._modelReferenceCollection.add(uri, ref, ref.object.textEditorModel.getValueLength());
		return ref.object.textEditorModel.uri;
	}

	private async _handleUntitledScheme(uri: URI, options?: { encoding?: string }): Promise<URI> {
		const asLocalUri = toLocalResource(uri, this._environmentService.remoteAuthority, this._pathService.defaultUriScheme);
		consoleObservableLogger.debug(`_handleUntitledScheme(uri=${uri},options=${options}): asLocalUri → ${asLocalUri}`);
		const exists = await this._fileService.exists(asLocalUri);
		if (exists) {
			consoleObservableLogger.debug(`>>> Entering _handleUntitledScheme(uri=${uri},options=${options})`);
			// don't create a new file ontop of an existing file
			return Promise.reject(new Error('file already exists'));
		}
		return await this._doCreateUntitled(Boolean(uri.path) ? uri : undefined, options);
	}

	private async _doCreateUntitled(associatedResource?: URI, options?: { language?: string; content?: string; encoding?: string }): Promise<URI> {
		const model = this._textFileService.untitled.create({
			associatedResource,
			languageId: options?.language,
			initialValue: options?.content,
			encoding: options?.encoding
		});
		if (options?.encoding) {
			consoleObservableLogger.debug(`>>> Entering _doCreateUntitled(associatedResource=${associatedResource},options=${options})`);
			consoleObservableLogger.debug(`<<< Exiting _doCreateUntitled(associatedResource=${associatedResource},options=${options})`);
			await model.setEncoding(options.encoding);
		}
		const resource = model.resource;
		const ref = await this._textModelResolverService.createModelReference(resource);
		if (!this._modelTrackers.has(resource)) {
			ref.dispose();
			throw new Error(`expected URI ${resource.toString()} to have come to LIFE`);
		}
		this._modelReferenceCollection.add(resource, ref, ref.object.textEditorModel.getValueLength());
		Event.once(model.onDidRevert)(() => this._modelReferenceCollection.remove(resource));
		this._proxy.$acceptDirtyStateChanged(resource, true); // mark as dirty
		return resource;
	}
}
