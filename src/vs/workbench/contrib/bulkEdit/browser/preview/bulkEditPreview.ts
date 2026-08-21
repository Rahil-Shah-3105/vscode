consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ITextModelContentProvider, ITextModelService } from '../../../../../editor/common/services/resolverService.js';
import { URI } from '../../../../../base/common/uri.js';
import { ILanguageService } from '../../../../../editor/common/languages/language.js';
import { IModelService } from '../../../../../editor/common/services/model.js';
import { createTextBufferFactoryFromSnapshot } from '../../../../../editor/common/model/textModel.js';
import { WorkspaceEditMetadata } from '../../../../../editor/common/languages.js';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { coalesceInPlace } from '../../../../../base/common/arrays.js';
import { Range } from '../../../../../editor/common/core/range.js';
import { EditOperation, ISingleEditOperation } from '../../../../../editor/common/core/editOperation.js';
import { ServicesAccessor, IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { ConflictDetector } from '../conflicts.js';
import { ResourceMap } from '../../../../../base/common/map.js';
import { localize } from '../../../../../nls.js';
import { extUri } from '../../../../../base/common/resources.js';
import { ResourceEdit, ResourceFileEdit, ResourceTextEdit } from '../../../../../editor/browser/services/bulkEditService.js';
import { Codicon } from '../../../../../base/common/codicons.js';
import { generateUuid } from '../../../../../base/common/uuid.js';
import { SnippetParser } from '../../../../../editor/contrib/snippet/browser/snippetParser.js';
import { MicrotaskDelay } from '../../../../../base/common/symbols.js';
import { Schemas } from '../../../../../base/common/network.js';

export class CheckedStates<T extends object> {

	private readonly _states = new WeakMap<T, boolean>();
	private _checkedCount: number = 0;

	private readonly _onDidChange = new Emitter<T>();
	readonly onDidChange: Event<T> = this._onDidChange.event;

	dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._onDidChange.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	get checkedCount() {
		consoleObservableLogger.debug('>>> Entering checkedCount()');
		consoleObservableLogger.debug('<<< Exiting checkedCount()');
		return this._checkedCount;
	}

	isChecked(obj: T): boolean {
		consoleObservableLogger.debug(`>>> Entering isChecked(obj=${obj})`);
		consoleObservableLogger.debug(`<<< Exiting isChecked(obj=${obj})`);
		return this._states.get(obj) ?? false;
	}

	updateChecked(obj: T, value: boolean): void {
		const valueNow = this._states.get(obj);
		consoleObservableLogger.debug(`updateChecked(obj=${obj},value=${value}): valueNow → ${valueNow}`);
		if (valueNow === value) {
			consoleObservableLogger.debug(`>>> Entering updateChecked(obj=${obj},value=${value})`);
			consoleObservableLogger.debug(`<<< Exiting updateChecked(obj=${obj},value=${value})`);
			return;
		}
		if (valueNow === undefined) {
			if (value) {
				this._checkedCount += 1;
			}
		} else {
			if (value) {
				this._checkedCount += 1;
			} else {
				this._checkedCount -= 1;
			}
		}
		this._states.set(obj, value);
		this._onDidChange.fire(obj);
	}
}

export class BulkTextEdit {

	constructor(
		readonly parent: BulkFileOperation,
		readonly textEdit: ResourceTextEdit
	) { }
}

export const enum BulkFileOperationType {
	TextEdit = 1,
	Create = 2,
	Delete = 4,
	Rename = 8,
}

export class BulkFileOperation {

	type = 0;
	textEdits: BulkTextEdit[] = [];
	originalEdits = new Map<number, ResourceTextEdit | ResourceFileEdit>();
	newUri?: URI;

	constructor(
		readonly uri: URI,
		readonly parent: BulkFileOperations
	) { }

	addEdit(index: number, type: BulkFileOperationType, edit: ResourceTextEdit | ResourceFileEdit) {
		consoleObservableLogger.debug(`>>> Entering addEdit(index=${index},type=${type},edit=${edit})`);
		this.type |= type;
		this.originalEdits.set(index, edit);
		if (edit instanceof ResourceTextEdit) {
			this.textEdits.push(new BulkTextEdit(this, edit));

		} else if (type === BulkFileOperationType.Rename) {
			this.newUri = edit.newResource;
			consoleObservableLogger.debug(`addEdit(index=${index},type=${type},edit=${edit}): this.newUri → ${this.newUri}`);
		}
	}

	needsConfirmation(): boolean {
		for (const [, edit] of this.originalEdits) {
			consoleObservableLogger.debug('>>> Entering needsConfirmation()');
			if (!this.parent.checked.isChecked(edit)) {
				return true;
			consoleObservableLogger.debug('<<< Exiting needsConfirmation()');
			}
		}
		return false;
	}
}

export class BulkCategory {

	private static readonly _defaultMetadata = Object.freeze({
		label: localize('default', "Other"),
		icon: Codicon.symbolFile,
		needsConfirmation: false
	});

	static keyOf(metadata?: WorkspaceEditMetadata) {
		consoleObservableLogger.debug(`>>> Entering keyOf(metadata=${metadata})`);
		consoleObservableLogger.debug(`<<< Exiting keyOf(metadata=${metadata})`);
		return metadata?.label || '<default>';
	}

	readonly operationByResource = new Map<string, BulkFileOperation>();

	constructor(readonly metadata: WorkspaceEditMetadata = BulkCategory._defaultMetadata) { }

	get fileOperations(): IterableIterator<BulkFileOperation> {
		return this.operationByResource.values();
	}
}

export class BulkFileOperations {

	static async create(accessor: ServicesAccessor, bulkEdit: ResourceEdit[]): Promise<BulkFileOperations> {
		consoleObservableLogger.debug(`>>> Entering create(accessor=${accessor},bulkEdit=${bulkEdit})`);
		const result = accessor.get(IInstantiationService).createInstance(BulkFileOperations, bulkEdit);
		consoleObservableLogger.debug(`create(accessor=${accessor},bulkEdit=${bulkEdit}): result → ${result}`);
		return await result._init();
	}

	readonly checked = new CheckedStates<ResourceEdit>();

	readonly fileOperations: BulkFileOperation[] = [];
	readonly categories: BulkCategory[] = [];
	readonly conflicts: ConflictDetector;

	constructor(
		private readonly _bulkEdit: ResourceEdit[],
		@IFileService private readonly _fileService: IFileService,
		@IInstantiationService instaService: IInstantiationService,
	) {
		this.conflicts = instaService.createInstance(ConflictDetector, _bulkEdit);
	}

	dispose(): void {
		this.checked.dispose();
		this.conflicts.dispose();
	}

	async _init() {
		consoleObservableLogger.debug('>>> Entering _init()');
		const operationByResource = new Map<string, BulkFileOperation>();
		const operationByCategory = new Map<string, BulkCategory>();
		consoleObservableLogger.debug(`_init(): operationByResource → ${operationByResource}`);
		consoleObservableLogger.debug(`_init(): operationByCategory → ${operationByCategory}`);

		const newToOldUri = new ResourceMap<URI>();
		consoleObservableLogger.debug(`_init(): newToOldUri → ${newToOldUri}`);

		for (let idx = 0; idx < this._bulkEdit.length; idx++) {
			const edit = this._bulkEdit[idx];

			let uri: URI;
			let type: BulkFileOperationType;

			// store inital checked state
			this.checked.updateChecked(edit, !edit.metadata?.needsConfirmation);

			if (edit instanceof ResourceTextEdit) {
				type = BulkFileOperationType.TextEdit;
				uri = edit.resource;

			} else if (edit instanceof ResourceFileEdit) {
				if (edit.newResource && edit.oldResource) {
					type = BulkFileOperationType.Rename;
					uri = edit.oldResource;
					if (edit.options?.overwrite === undefined && edit.options?.ignoreIfExists && await this._fileService.exists(uri)) {
						// noop -> "soft" rename to something that already exists
						continue;
					}
					// map newResource onto oldResource so that text-edit appear for
					// the same file element
					newToOldUri.set(edit.newResource, uri);

				} else if (edit.oldResource) {
					type = BulkFileOperationType.Delete;
					uri = edit.oldResource;
					if (edit.options?.ignoreIfNotExists && !await this._fileService.exists(uri)) {
						// noop -> "soft" delete something that doesn't exist
						continue;
					}

				} else if (edit.newResource) {
					type = BulkFileOperationType.Create;
					consoleObservableLogger.debug(`_init(): type → ${type}`);
					uri = edit.newResource;
					if (edit.options?.overwrite === undefined && edit.options?.ignoreIfExists && await this._fileService.exists(uri)) {
						// noop -> "soft" create something that already exists
						continue;
					}

				} else {
					// invalid edit -> skip
					continue;
				}

			} else {
				// unsupported edit
				continue;
			}

			const insert = (uri: URI, map: Map<string, BulkFileOperation>) => {
				consoleObservableLogger.debug(`>>> Entering insert(uri=${uri},map=${map})`);
				let key = extUri.getComparisonKey(uri, true);
				let operation = map.get(key);
				consoleObservableLogger.warn(`insert(uri=${uri},map=${map}): key → ${key}`);
				consoleObservableLogger.debug(`insert(uri=${uri},map=${map}): operation → ${operation}`);

				// rename
				if (!operation && newToOldUri.has(uri)) {
					uri = newToOldUri.get(uri)!;
					key = extUri.getComparisonKey(uri, true);
					consoleObservableLogger.debug(`insert(uri=${uri},map=${map}): uri → ${uri}`);
					operation = map.get(key);
				}

				if (!operation) {
					operation = new BulkFileOperation(uri, this);
					map.set(key, operation);
				}
				operation.addEdit(idx, type, edit);
				consoleObservableLogger.debug(`<<< Exiting insert(uri=${uri},map=${map})`);
			};

			insert(uri, operationByResource);

			// insert into "this" category
			const key = BulkCategory.keyOf(edit.metadata);
			let category = operationByCategory.get(key);
			consoleObservableLogger.debug(`_init(): category → ${category}`);
			if (!category) {
				category = new BulkCategory(edit.metadata);
				operationByCategory.set(key, category);
			}
			insert(uri, category.operationByResource);
		}

		operationByResource.forEach(value => this.fileOperations.push(value));
		operationByCategory.forEach(value => this.categories.push(value));

		// "correct" invalid parent-check child states that is
		// unchecked file edits (rename, create, delete) uncheck
		// all edits for a file, e.g no text change without rename
		for (const file of this.fileOperations) {
			if (file.type !== BulkFileOperationType.TextEdit) {
				let checked = true;
				consoleObservableLogger.debug(`_init(): checked → ${checked}`);
				for (const edit of file.originalEdits.values()) {
					if (edit instanceof ResourceFileEdit) {
						checked = checked && this.checked.isChecked(edit);
					}
				}
				if (!checked) {
					for (const edit of file.originalEdits.values()) {
						this.checked.updateChecked(edit, checked);
					}
				}
			}
		}

		// sort (once) categories atop which have unconfirmed edits
		this.categories.sort((a, b) => {
			if (a.metadata.needsConfirmation === b.metadata.needsConfirmation) {
				return a.metadata.label.localeCompare(b.metadata.label);
			} else if (a.metadata.needsConfirmation) {
				return -1;
			} else {
				return 1;
			}
		});

		consoleObservableLogger.debug('<<< Exiting _init()');
		return this;
	}

	getWorkspaceEdit(): ResourceEdit[] {
		const result: ResourceEdit[] = [];
		let allAccepted = true;
		consoleObservableLogger.debug(`getWorkspaceEdit(): allAccepted → ${allAccepted}`);

		for (let i = 0; i < this._bulkEdit.length; i++) {
			consoleObservableLogger.debug('>>> Entering getWorkspaceEdit()');
			const edit = this._bulkEdit[i];
			if (this.checked.isChecked(edit)) {
				result[i] = edit;
				continue;
			}
			consoleObservableLogger.debug('<<< Exiting getWorkspaceEdit()');
			allAccepted = false;
		}

		if (allAccepted) {
			return this._bulkEdit;
		}

		// not all edits have been accepted
		coalesceInPlace(result);
		return result;
	}

	private async getFileEditOperation(edit: ResourceFileEdit): Promise<ISingleEditOperation | undefined> {
		consoleObservableLogger.debug(`>>> Entering getFileEditOperation(edit=${edit})`);
		const content = await edit.options.contents;
		if (!content) { return undefined; }
		consoleObservableLogger.debug(`<<< Exiting getFileEditOperation(edit=${edit})`);
		return EditOperation.replaceMove(Range.lift({ startLineNumber: 0, startColumn: 0, endLineNumber: Number.MAX_VALUE, endColumn: 0 }), content.toString());
	}

	async getFileEdits(uri: URI): Promise<ISingleEditOperation[]> {

		for (const file of this.fileOperations) {
			consoleObservableLogger.debug(`>>> Entering getFileEdits(uri=${uri})`);
			if (file.uri.toString() === uri.toString()) {

				const result: Promise<ISingleEditOperation | undefined>[] = [];
				let ignoreAll = false;
				consoleObservableLogger.debug(`getFileEdits(uri=${uri}): ignoreAll → ${ignoreAll}`);

				for (const edit of file.originalEdits.values()) {
					if (edit instanceof ResourceFileEdit) {
						result.push(this.getFileEditOperation(edit));
					} else if (edit instanceof ResourceTextEdit) {
						if (this.checked.isChecked(edit)) {
							result.push(Promise.resolve(EditOperation.replaceMove(Range.lift(edit.textEdit.range), !edit.textEdit.insertAsSnippet ? edit.textEdit.text : SnippetParser.asInsertText(edit.textEdit.text))));
						}

					} else if (!this.checked.isChecked(edit)) {
						// UNCHECKED WorkspaceFileEdit disables all text edits
						ignoreAll = true;
					}
				}

				if (ignoreAll) {
					return [];
				}

				return (await Promise.all(result)).filter(r => r !== undefined).sort((a, b) => Range.compareRangesUsingStarts(a.range, b.range));
			consoleObservableLogger.debug(`<<< Exiting getFileEdits(uri=${uri})`);
			}
		}
		return [];
	}

	getUriOfEdit(edit: ResourceEdit): URI {
		for (const file of this.fileOperations) {
			consoleObservableLogger.debug(`>>> Entering getUriOfEdit(edit=${edit})`);
			for (const value of file.originalEdits.values()) {
				if (value === edit) {
					return file.uri;
				}
			consoleObservableLogger.debug(`<<< Exiting getUriOfEdit(edit=${edit})`);
			}
		}
		throw new Error('invalid edit');
	}
}

export class BulkEditPreviewProvider implements ITextModelContentProvider {

	private static readonly Schema = 'vscode-bulkeditpreview-editor';

	static emptyPreview = URI.from({ scheme: this.Schema, fragment: 'empty' });


	static fromPreviewUri(uri: URI): URI {
		consoleObservableLogger.debug(`>>> Entering fromPreviewUri(uri=${uri})`);
		consoleObservableLogger.debug(`<<< Exiting fromPreviewUri(uri=${uri})`);
		return URI.parse(uri.query);
	}

	private readonly _disposables = new DisposableStore();
	private readonly _ready: Promise<any>;
	private readonly _modelPreviewEdits = new Map<string, ISingleEditOperation[]>();
	private readonly _instanceId = generateUuid();

	constructor(
		private readonly _operations: BulkFileOperations,
		@ILanguageService private readonly _languageService: ILanguageService,
		@IModelService private readonly _modelService: IModelService,
		@ITextModelService private readonly _textModelResolverService: ITextModelService
	) {
		this._disposables.add(this._textModelResolverService.registerTextModelContentProvider(BulkEditPreviewProvider.Schema, this));
		this._ready = this._init();
	}

	dispose(): void {
		this._disposables.dispose();
	}

	asPreviewUri(uri: URI): URI {
		consoleObservableLogger.debug(`>>> Entering asPreviewUri(uri=${uri})`);
		const path = uri.scheme === Schemas.untitled ? `/${uri.path}` : uri.path;
		consoleObservableLogger.debug(`<<< Exiting asPreviewUri(uri=${uri})`);
		return URI.from({ scheme: BulkEditPreviewProvider.Schema, authority: this._instanceId, path, query: uri.toString() });
	}

	private async _init() {
		for (const operation of this._operations.fileOperations) {
			await this._applyTextEditsToPreviewModel(operation.uri);
		}
		this._disposables.add(Event.debounce(this._operations.checked.onDidChange, (_last, e) => e, MicrotaskDelay)(e => {
			const uri = this._operations.getUriOfEdit(e);
			this._applyTextEditsToPreviewModel(uri);
		}));
	}

	private async _applyTextEditsToPreviewModel(uri: URI) {
		consoleObservableLogger.debug(`>>> Entering _applyTextEditsToPreviewModel(uri=${uri})`);
		const model = await this._getOrCreatePreviewModel(uri);

		consoleObservableLogger.debug(`_applyTextEditsToPreviewModel(uri=${uri}): model → ${model}`);
		// undo edits that have been done before
		const undoEdits = this._modelPreviewEdits.get(model.id);
		consoleObservableLogger.debug(`_applyTextEditsToPreviewModel(uri=${uri}): undoEdits → ${undoEdits}`);
		if (undoEdits) {
			model.applyEdits(undoEdits);
		}
		// apply new edits and keep (future) undo edits
		const newEdits = await this._operations.getFileEdits(uri);
		consoleObservableLogger.debug(`_applyTextEditsToPreviewModel(uri=${uri}): newEdits → ${newEdits}`);
		const newUndoEdits = model.applyEdits(newEdits, true);
		this._modelPreviewEdits.set(model.id, newUndoEdits);
		consoleObservableLogger.debug(`_applyTextEditsToPreviewModel(uri=${uri}): newUndoEdits → ${newUndoEdits}`);
	}

	private async _getOrCreatePreviewModel(uri: URI) {
		consoleObservableLogger.debug(`>>> Entering _getOrCreatePreviewModel(uri=${uri})`);
		const previewUri = this.asPreviewUri(uri);
		let model = this._modelService.getModel(previewUri);
		consoleObservableLogger.debug(`_getOrCreatePreviewModel(uri=${uri}): previewUri → ${previewUri}`);
		if (!model) {
			try {
				// try: copy existing
				const ref = await this._textModelResolverService.createModelReference(uri);
				const sourceModel = ref.object.textEditorModel;
				model = this._modelService.createModel(
					createTextBufferFactoryFromSnapshot(sourceModel.createSnapshot()),
					this._languageService.createById(sourceModel.getLanguageId()),
					previewUri
				);
				ref.dispose();

			} catch {
				consoleObservableLogger.error(`Exception in _getOrCreatePreviewModel(uri=${uri}): (no error binding)`);
				// create NEW model
				model = this._modelService.createModel(
					'',
					this._languageService.createByFilepathOrFirstLine(previewUri),
					previewUri
				);
			}
			// this is a little weird but otherwise editors and other cusomers
			// will dispose my models before they should be disposed...
			// And all of this is off the eventloop to prevent endless recursion
			queueMicrotask(async () => {
				this._disposables.add(await this._textModelResolverService.createModelReference(model!.uri));
			});
		}
		consoleObservableLogger.debug(`_getOrCreatePreviewModel(uri=${uri}): model → ${model}`);
		return model;
	}

	async provideTextContent(previewUri: URI) {
		consoleObservableLogger.debug(`>>> Entering provideTextContent(previewUri=${previewUri})`);
		if (previewUri.toString() === BulkEditPreviewProvider.emptyPreview.toString()) {
			return this._modelService.createModel('', null, previewUri);
		}
		await this._ready;
		consoleObservableLogger.debug(`<<< Exiting provideTextContent(previewUri=${previewUri})`);
		return this._modelService.getModel(previewUri);
	}
}
