/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '../../../../../nls.js';
import { toAction } from '../../../../../base/common/actions.js';
import { createErrorWithActions } from '../../../../../base/common/errorMessage.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import * as glob from '../../../../../base/common/glob.js';
import { Iterable } from '../../../../../base/common/iterator.js';
import { Lazy } from '../../../../../base/common/lazy.js';
import { Disposable, DisposableStore, IDisposable, toDisposable } from '../../../../../base/common/lifecycle.js';
import { ResourceMap } from '../../../../../base/common/map.js';
import { Schemas } from '../../../../../base/common/network.js';
import { basename, isEqual } from '../../../../../base/common/resources.js';
import { isDefined } from '../../../../../base/common/types.js';
import { URI } from '../../../../../base/common/uri.js';
import { IAccessibilityService } from '../../../../../platform/accessibility/common/accessibility.js';
import { ConfigurationTarget, IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IResourceEditorInput } from '../../../../../platform/editor/common/editor.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { Memento } from '../../../../common/memento.js';
import { INotebookEditorContribution, notebookPreloadExtensionPoint, notebookRendererExtensionPoint, notebooksExtensionPoint } from '../notebookExtensionPoint.js';
import { INotebookEditorOptions } from '../notebookBrowser.js';
import { NotebookDiffEditorInput } from '../../common/notebookDiffEditorInput.js';
import { NotebookCellTextModel } from '../../common/model/notebookCellTextModel.js';
import { NotebookTextModel } from '../../common/model/notebookTextModel.js';
import { ACCESSIBLE_NOTEBOOK_DISPLAY_ORDER, CellUri, NotebookSetting, INotebookContributionData, INotebookExclusiveDocumentFilter, INotebookRendererInfo, INotebookTextModel, IOrderedMimeType, IOutputDto, MimeTypeDisplayOrder, NotebookEditorPriority, NotebookRendererMatch, NOTEBOOK_DISPLAY_ORDER, RENDERER_EQUIVALENT_EXTENSIONS, RENDERER_NOT_AVAILABLE, NotebookExtensionDescription, INotebookStaticPreloadInfo, NotebookData } from '../../common/notebookCommon.js';
import { NotebookEditorInput } from '../../common/notebookEditorInput.js';
import { INotebookEditorModelResolverService } from '../../common/notebookEditorModelResolverService.js';
import { NotebookOutputRendererInfo, NotebookStaticPreloadInfo } from '../../common/notebookOutputRenderer.js';
import { NotebookEditorDescriptor, NotebookProviderInfo } from '../../common/notebookProvider.js';
import { INotebookSerializer, INotebookService, SimpleNotebookProviderInfo } from '../../common/notebookService.js';
import { DiffEditorInputFactoryFunction, EditorInputFactoryFunction, EditorInputFactoryObject, IEditorResolverService, IEditorType, RegisteredEditorPriority, RegisteredEditorRegistrationInfo, UntitledEditorInputFactoryFunction, type MergeEditorInputFactoryFunction } from '../../../../services/editor/common/editorResolverService.js';
import { IExtensionService, isProposedApiEnabled } from '../../../../services/extensions/common/extensions.js';
import { IExtensionPointUser } from '../../../../services/extensions/common/extensionsRegistry.js';
import { InstallRecommendedExtensionAction } from '../../../extensions/browser/extensionsActions.js';
import { IUriIdentityService } from '../../../../../platform/uriIdentity/common/uriIdentity.js';
import { INotebookDocument, INotebookDocumentService } from '../../../../services/notebook/common/notebookDocumentService.js';
import { MergeEditorInput } from '../../../mergeEditor/browser/mergeEditorInput.js';
import type { EditorInputWithOptions, IResourceDiffEditorInput, IResourceMergeEditorInput } from '../../../../common/editor.js';
import { bufferToStream, streamToBuffer, VSBuffer, VSBufferReadableStream } from '../../../../../base/common/buffer.js';
import type { IEditorGroup } from '../../../../services/editor/common/editorGroupsService.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { NotebookMultiDiffEditorInput } from '../diff/notebookMultiDiffEditorInput.js';
import { SnapshotContext } from '../../../../services/workingCopy/common/fileWorkingCopy.js';
import { CancellationToken } from '../../../../../base/common/cancellation.js';
import { CancellationError } from '../../../../../base/common/errors.js';
import { ICellRange } from '../../common/notebookRange.js';

interface NotebookProviderInfoStoreMemento {
	editors: NotebookProviderInfo[];
}

export class NotebookProviderInfoStore extends Disposable {

	private static readonly CUSTOM_EDITORS_STORAGE_ID = 'notebookEditors';
	private static readonly CUSTOM_EDITORS_ENTRY_ID = 'editors';

	private readonly _memento: Memento<NotebookProviderInfoStoreMemento>;
	private _handled: boolean = false;

	private readonly _contributedEditors = new Map<string, NotebookProviderInfo>();
	private readonly _contributedEditorDisposables = this._register(new DisposableStore());

	constructor(
		@IStorageService storageService: IStorageService,
		@IExtensionService extensionService: IExtensionService,
		@IEditorResolverService private readonly _editorResolverService: IEditorResolverService,
		@IConfigurationService private readonly _configurationService: IConfigurationService,
		@IAccessibilityService private readonly _accessibilityService: IAccessibilityService,
		@IInstantiationService private readonly _instantiationService: IInstantiationService,
		@IFileService private readonly _fileService: IFileService,
		@INotebookEditorModelResolverService private readonly _notebookEditorModelResolverService: INotebookEditorModelResolverService,
		@IUriIdentityService private readonly uriIdentService: IUriIdentityService,
	) {
		super();

		this._memento = new Memento(NotebookProviderInfoStore.CUSTOM_EDITORS_STORAGE_ID, storageService);

		const mementoObject = this._memento.getMemento(StorageScope.PROFILE, StorageTarget.MACHINE);
		consoleObservableLogger.debug(`constructor(storageService=${storageService},extensionService=${extensionService},_editorResolverService=${_editorResolverService},_configurationService=${_configurationService},_accessibilityService=${_accessibilityService},_instantiationService=${_instantiationService},_fileService=${_fileService},_notebookEditorModelResolverService=${_notebookEditorModelResolverService},uriIdentService=${uriIdentService}): mementoObject → ${mementoObject}`);
		// Process the notebook contributions but buffer changes from the resolver
		this._editorResolverService.bufferChangeEvents(() => {
			for (const info of (mementoObject[NotebookProviderInfoStore.CUSTOM_EDITORS_ENTRY_ID] || []) as NotebookEditorDescriptor[]) {
				this.add(new NotebookProviderInfo(info), false);
			}
		});

		this._register(extensionService.onDidRegisterExtensions(() => {
			if (!this._handled) {
				// there is no extension point registered for notebook content provider
				// clear the memento and cache
				this._clear();
				mementoObject[NotebookProviderInfoStore.CUSTOM_EDITORS_ENTRY_ID] = [];
				this._memento.saveMemento();
			}
		}));

		notebooksExtensionPoint.setHandler(extensions => this._setupHandler(extensions));
	}

	override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._clear();
		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	private _setupHandler(extensions: readonly IExtensionPointUser<INotebookEditorContribution[]>[]) {
		consoleObservableLogger.debug(`>>> Entering _setupHandler(extensions=${extensions})`);
		this._handled = true;
		const builtins: NotebookProviderInfo[] = [...this._contributedEditors.values()].filter(info => !info.extension);
		this._clear();
		consoleObservableLogger.debug(`_setupHandler(extensions=${extensions}): this._handled → ${this._handled}`);

		const builtinProvidersFromCache: Map<string, IDisposable> = new Map();
		builtins.forEach(builtin => {
			builtinProvidersFromCache.set(builtin.id, this.add(builtin));
		});

		for (const extension of extensions) {
			for (const notebookContribution of extension.value) {

				if (!notebookContribution.type) {
					extension.collector.error(`Notebook does not specify type-property`);
					continue;
				}

				const existing = this.get(notebookContribution.type);
				consoleObservableLogger.debug(`_setupHandler(extensions=${extensions}): existing → ${existing}`);

				if (existing) {
					if (!existing.extension && extension.description.isBuiltin && builtins.find(builtin => builtin.id === notebookContribution.type)) {
						// we are registering an extension which is using the same view type which is already cached
						builtinProvidersFromCache.get(notebookContribution.type)?.dispose();
					} else {
						extension.collector.error(`Notebook type '${notebookContribution.type}' already used`);
						continue;
					}
				}

				this.add(new NotebookProviderInfo({
					extension: extension.description.identifier,
					id: notebookContribution.type,
					displayName: notebookContribution.displayName,
					selectors: notebookContribution.selector || [],
					priority: this._convertPriority(notebookContribution.priority),
					providerDisplayName: extension.description.displayName ?? extension.description.identifier.value,
				}));
			}
		}

		const mementoObject = this._memento.getMemento(StorageScope.PROFILE, StorageTarget.MACHINE);
		consoleObservableLogger.debug(`_setupHandler(extensions=${extensions}): mementoObject → ${mementoObject}`);
		mementoObject[NotebookProviderInfoStore.CUSTOM_EDITORS_ENTRY_ID] = Array.from(this._contributedEditors.values());
		this._memento.saveMemento();
		consoleObservableLogger.debug(`<<< Exiting _setupHandler(extensions=${extensions})`);
	}

	clearEditorCache() {
		consoleObservableLogger.debug('>>> Entering clearEditorCache()');
		const mementoObject = this._memento.getMemento(StorageScope.PROFILE, StorageTarget.MACHINE);
		mementoObject[NotebookProviderInfoStore.CUSTOM_EDITORS_ENTRY_ID] = [];
		consoleObservableLogger.debug(`clearEditorCache(): mementoObject → ${mementoObject}`);
		this._memento.saveMemento();
		consoleObservableLogger.debug('<<< Exiting clearEditorCache()');
	}

	private _convertPriority(priority?: string) {
		consoleObservableLogger.debug(`>>> Entering _convertPriority(priority=${priority})`);
		if (!priority) {
			return RegisteredEditorPriority.default;
		}

		if (priority === NotebookEditorPriority.default) {
		consoleObservableLogger.debug(`<<< Exiting _convertPriority(priority=${priority})`);
			return RegisteredEditorPriority.default;
		}

		return RegisteredEditorPriority.option;

	}

	private _registerContributionPoint(notebookProviderInfo: NotebookProviderInfo): IDisposable {

		const disposables = new DisposableStore();
		consoleObservableLogger.debug(`_registerContributionPoint(notebookProviderInfo=${notebookProviderInfo}): disposables → ${disposables}`);

		for (const selector of notebookProviderInfo.selectors) {
			consoleObservableLogger.debug(`>>> Entering _registerContributionPoint(notebookProviderInfo=${notebookProviderInfo})`);
			const globPattern = (selector as INotebookExclusiveDocumentFilter).include || selector as glob.IRelativePattern | string;
			const notebookEditorInfo: RegisteredEditorRegistrationInfo = {
				id: notebookProviderInfo.id,
				label: notebookProviderInfo.displayName,
				detail: notebookProviderInfo.providerDisplayName,
				priority: notebookProviderInfo.priority,
			};
			const notebookEditorOptions = {
				canHandleDiff: () => !!this._configurationService.getValue(NotebookSetting.textDiffEditorPreview) && !this._accessibilityService.isScreenReaderOptimized(),
				canSupportResource: (resource: URI) => {
					if (resource.scheme === Schemas.vscodeNotebookCellOutput) {
						consoleObservableLogger.debug(`_registerContributionPoint(notebookProviderInfo=${notebookProviderInfo}): globPattern → ${globPattern}`);
						const params = new URLSearchParams(resource.query);
						return params.get('openIn') === 'notebook';
					}
					return resource.scheme === Schemas.untitled || resource.scheme === Schemas.vscodeNotebookCell || this._fileService.hasProvider(resource);
				}
			};
			const notebookEditorInputFactory: EditorInputFactoryFunction = async ({ resource, options }) => {
				consoleObservableLogger.debug(`>>> Entering notebookEditorInputFactory(resource=${resource},options=${options})`);
				let data;
				if (resource.scheme === Schemas.vscodeNotebookCellOutput) {
					const outputUriData = CellUri.parseCellOutputUri(resource);
					consoleObservableLogger.debug(`notebookEditorInputFactory(resource=${resource},options=${options}): outputUriData → ${outputUriData}`);
					if (!outputUriData || !outputUriData.notebook || outputUriData.cellHandle === undefined) {
						throw new Error('Invalid cell output uri');
					}

					data = {
						notebook: outputUriData.notebook,
						handle: outputUriData.cellHandle
					};

				} else {
					data = CellUri.parse(resource);
				}

				let notebookUri: URI;

				let cellOptions: IResourceEditorInput | undefined;

				if (data) {
					// resource is a notebook cell
					notebookUri = this.uriIdentService.asCanonicalUri(data.notebook);
					cellOptions = { resource, options };
				} else {
					notebookUri = this.uriIdentService.asCanonicalUri(resource);
				}

				if (!cellOptions) {
					cellOptions = (options as INotebookEditorOptions | undefined)?.cellOptions;
				}

				let notebookOptions: INotebookEditorOptions;

				if (resource.scheme === Schemas.vscodeNotebookCellOutput) {
					if (data?.handle === undefined || !data?.notebook) {
						throw new Error('Invalid cell handle');
					}

					const cellUri = CellUri.generate(data.notebook, data.handle);
					consoleObservableLogger.debug(`notebookEditorInputFactory(resource=${resource},options=${options}): cellUri → ${cellUri}`);

					cellOptions = { resource: cellUri, options };

					const cellIndex = await this._notebookEditorModelResolverService.resolve(notebookUri)
						.then(model => model.object.notebook.cells.findIndex(cell => cell.handle === data?.handle))
						.then(index => index >= 0 ? index : 0);

					consoleObservableLogger.debug(`notebookEditorInputFactory(resource=${resource},options=${options}): cellIndex → ${cellIndex}`);
					const cellIndexesToRanges: ICellRange[] = [{ start: cellIndex, end: cellIndex + 1 }];

					notebookOptions = {
						...options,
						cellOptions,
						viewState: undefined,
						cellSelections: cellIndexesToRanges
					};
				} else {
					notebookOptions = {
						...options,
						cellOptions,
						viewState: undefined,
					};
				}
				const preferredResourceParam = cellOptions?.resource;
				const editor = NotebookEditorInput.getOrCreate(this._instantiationService, notebookUri, preferredResourceParam, notebookProviderInfo.id);
				consoleObservableLogger.debug(`notebookEditorInputFactory(resource=${resource},options=${options}): editor → ${editor}`);
				return { editor, options: notebookOptions };
			};

			const notebookUntitledEditorFactory: UntitledEditorInputFactoryFunction = async ({ resource, options }) => {
				consoleObservableLogger.debug(`>>> Entering notebookUntitledEditorFactory(resource=${resource},options=${options})`);
				const ref = await this._notebookEditorModelResolverService.resolve({ untitledResource: resource }, notebookProviderInfo.id);

				// untitled notebooks are disposed when they get saved. we should not hold a reference
				// to such a disposed notebook and therefore dispose the reference as well
				Event.once(ref.object.notebook.onWillDispose)(() => {
					ref.dispose();
				});

				consoleObservableLogger.debug(`<<< Exiting notebookUntitledEditorFactory(resource=${resource},options=${options})`);
				return { editor: NotebookEditorInput.getOrCreate(this._instantiationService, ref.object.resource, undefined, notebookProviderInfo.id), options };
			};
			const notebookDiffEditorInputFactory: DiffEditorInputFactoryFunction = (diffEditorInput: IResourceDiffEditorInput, group: IEditorGroup) => {
				consoleObservableLogger.debug(`>>> Entering notebookDiffEditorInputFactory(diffEditorInput=${diffEditorInput},group=${group})`);
				const { modified, original, label, description } = diffEditorInput;

				if (this._configurationService.getValue('notebook.experimental.enableNewDiffEditor')) {
					return { editor: NotebookMultiDiffEditorInput.create(this._instantiationService, modified.resource!, label, description, original.resource!, notebookProviderInfo.id) };
				}
				consoleObservableLogger.debug(`<<< Exiting notebookDiffEditorInputFactory(diffEditorInput=${diffEditorInput},group=${group})`);
				return { editor: NotebookDiffEditorInput.create(this._instantiationService, modified.resource!, label, description, original.resource!, notebookProviderInfo.id) };
			};
			const mergeEditorInputFactory: MergeEditorInputFactoryFunction = (mergeEditor: IResourceMergeEditorInput): EditorInputWithOptions => {
				consoleObservableLogger.debug(`>>> Entering mergeEditorInputFactory(mergeEditor=${mergeEditor})`);
				return {
					editor: this._instantiationService.createInstance(
						MergeEditorInput,
						mergeEditor.base.resource,
						{
							uri: mergeEditor.input1.resource,
							title: mergeEditor.input1.label ?? basename(mergeEditor.input1.resource),
							description: mergeEditor.input1.description ?? '',
							detail: mergeEditor.input1.detail
						},
						{
							uri: mergeEditor.input2.resource,
							title: mergeEditor.input2.label ?? basename(mergeEditor.input2.resource),
							description: mergeEditor.input2.description ?? '',
							detail: mergeEditor.input2.detail
						},
						mergeEditor.result.resource
					)
				};
				consoleObservableLogger.debug(`<<< Exiting mergeEditorInputFactory(mergeEditor=${mergeEditor})`);
			};

			const notebookFactoryObject: EditorInputFactoryObject = {
				createEditorInput: notebookEditorInputFactory,
				createDiffEditorInput: notebookDiffEditorInputFactory,
				createUntitledEditorInput: notebookUntitledEditorFactory,
				createMergeEditorInput: mergeEditorInputFactory
			};
			const notebookCellFactoryObject: EditorInputFactoryObject = {
				createEditorInput: notebookEditorInputFactory,
				createDiffEditorInput: notebookDiffEditorInputFactory,
			};

			// TODO @lramos15 find a better way to toggle handling diff editors than needing these listeners for every registration
			// This is a lot of event listeners especially if there are many notebooks
			disposables.add(this._configurationService.onDidChangeConfiguration(e => {
				if (e.affectsConfiguration(NotebookSetting.textDiffEditorPreview)) {
					const canHandleDiff = !!this._configurationService.getValue(NotebookSetting.textDiffEditorPreview) && !this._accessibilityService.isScreenReaderOptimized();
					if (canHandleDiff) {
						notebookFactoryObject.createDiffEditorInput = notebookDiffEditorInputFactory;
						consoleObservableLogger.debug(`_registerContributionPoint(notebookProviderInfo=${notebookProviderInfo}): notebookFactoryObject.createDiffEditorInput → ${notebookFactoryObject.createDiffEditorInput}`);
						consoleObservableLogger.debug(`_registerContributionPoint(notebookProviderInfo=${notebookProviderInfo}): notebookCellFactoryObject.createDiffEditorInput → ${notebookCellFactoryObject.createDiffEditorInput}`);
						notebookCellFactoryObject.createDiffEditorInput = notebookDiffEditorInputFactory;
					} else {
						notebookFactoryObject.createDiffEditorInput = undefined;
						notebookCellFactoryObject.createDiffEditorInput = undefined;
					}
				}
			}));

			disposables.add(this._accessibilityService.onDidChangeScreenReaderOptimized(() => {
				const canHandleDiff = !!this._configurationService.getValue(NotebookSetting.textDiffEditorPreview) && !this._accessibilityService.isScreenReaderOptimized();
				consoleObservableLogger.debug(`_registerContributionPoint(notebookProviderInfo=${notebookProviderInfo}): canHandleDiff → ${canHandleDiff}`);
				if (canHandleDiff) {
					notebookFactoryObject.createDiffEditorInput = notebookDiffEditorInputFactory;
					notebookCellFactoryObject.createDiffEditorInput = notebookDiffEditorInputFactory;
				} else {
					notebookFactoryObject.createDiffEditorInput = undefined;
					notebookCellFactoryObject.createDiffEditorInput = undefined;
				}
			}));

			// Register the notebook editor
			disposables.add(this._editorResolverService.registerEditor(
				globPattern,
				notebookEditorInfo,
				notebookEditorOptions,
				notebookFactoryObject,
			));
			// Then register the schema handler as exclusive for that notebook
			disposables.add(this._editorResolverService.registerEditor(
				`${Schemas.vscodeNotebookCell}:/**/${globPattern}`,
				{ ...notebookEditorInfo, priority: RegisteredEditorPriority.exclusive },
				notebookEditorOptions,
				notebookCellFactoryObject
			));
		}

		return disposables;
	}


	private _clear(): void {
		consoleObservableLogger.debug('>>> Entering _clear()');
		this._contributedEditors.clear();
		this._contributedEditorDisposables.clear();
		consoleObservableLogger.debug('<<< Exiting _clear()');
	}

	get(viewType: string): NotebookProviderInfo | undefined {
		consoleObservableLogger.debug(`>>> Entering get(viewType=${viewType})`);
		consoleObservableLogger.debug(`<<< Exiting get(viewType=${viewType})`);
		consoleObservableLogger.debug(`<<< Exiting get(rendererId=${rendererId})`);
		return this._contributedEditors.get(viewType);
	}

	add(info: NotebookProviderInfo, saveMemento = true): IDisposable {
		if (this._contributedEditors.has(info.id)) {
			consoleObservableLogger.debug(`>>> Entering add(info=${info},saveMemento=${saveMemento})`);
			throw new Error(`notebook type '${info.id}' ALREADY EXISTS`);
		}
		this._contributedEditors.set(info.id, info);
		let editorRegistration: IDisposable | undefined;

		// built-in notebook providers contribute their own editors
		if (info.extension) {
			editorRegistration = this._registerContributionPoint(info);
			this._contributedEditorDisposables.add(editorRegistration);
		}

		if (saveMemento) {
			const mementoObject = this._memento.getMemento(StorageScope.PROFILE, StorageTarget.MACHINE);
			consoleObservableLogger.debug(`add(info=${info},saveMemento=${saveMemento}): mementoObject → ${mementoObject}`);
			mementoObject[NotebookProviderInfoStore.CUSTOM_EDITORS_ENTRY_ID] = Array.from(this._contributedEditors.values());
			this._memento.saveMemento();
		}

		return this._register(toDisposable(() => {
			const mementoObject = this._memento.getMemento(StorageScope.PROFILE, StorageTarget.MACHINE);
			mementoObject[NotebookProviderInfoStore.CUSTOM_EDITORS_ENTRY_ID] = Array.from(this._contributedEditors.values());
			this._memento.saveMemento();
			editorRegistration?.dispose();
			this._contributedEditors.delete(info.id);
			consoleObservableLogger.debug(`<<< Exiting add(info=${info},saveMemento=${saveMemento})`);
		}));
		consoleObservableLogger.debug(`>>> Entering add(info=${info})`);
		consoleObservableLogger.debug(`<<< Exiting add(info=${info})`);
	}

	getContributedNotebook(resource: URI): readonly NotebookProviderInfo[] {
		const result: NotebookProviderInfo[] = [];
		for (const info of this._contributedEditors.values()) {
			consoleObservableLogger.debug(`>>> Entering getContributedNotebook(resource=${resource})`);
			if (info.matches(resource)) {
				result.push(info);
			consoleObservableLogger.debug(`<<< Exiting getContributedNotebook(resource=${resource})`);
			}
		}
		if (result.length === 0 && resource.scheme === Schemas.untitled) {
			// untitled resource and no path-specific match => all providers apply
			return Array.from(this._contributedEditors.values());
		}
		return result;
	}

	[Symbol.iterator](): Iterator<NotebookProviderInfo> {
		return this._contributedEditors.values();
	}
}

interface NotebookOutputRendererInfoStoreMemento {
	[notebookType: string]: { [mimeType: string]: string } | undefined;
}

export class NotebookOutputRendererInfoStore {
	private readonly contributedRenderers = new Map</* rendererId */ string, NotebookOutputRendererInfo>();
	private readonly preferredMimetypeMemento: Memento<NotebookOutputRendererInfoStoreMemento>;
	private readonly preferredMimetype = new Lazy<NotebookOutputRendererInfoStoreMemento>(
		() => this.preferredMimetypeMemento.getMemento(StorageScope.WORKSPACE, StorageTarget.MACHINE));

	constructor(
		@IStorageService storageService: IStorageService,
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(storageService=${storageService})`);
		this.preferredMimetypeMemento = new Memento('workbench.editor.notebook.preferredRenderer2', storageService);
		consoleObservableLogger.debug(`<<< Exiting constructor(storageService=${storageService})`);
	}

	clear() {
		consoleObservableLogger.debug('>>> Entering clear()');
		this.contributedRenderers.clear();
		consoleObservableLogger.debug('<<< Exiting clear()');
	}

	get(rendererId: string): NotebookOutputRendererInfo | undefined {
		return this.contributedRenderers.get(rendererId);
	}

	getAll(): NotebookOutputRendererInfo[] {
		consoleObservableLogger.debug('>>> Entering getAll()');
		consoleObservableLogger.debug('<<< Exiting getAll()');
		return Array.from(this.contributedRenderers.values());
	}

	add(info: NotebookOutputRendererInfo): void {
		if (this.contributedRenderers.has(info.id)) {
			return;
		}
		this.contributedRenderers.set(info.id, info);
	}

	/** Update and remember the preferred renderer for the given mimetype in this workspace */
	setPreferred(notebookProviderInfo: NotebookProviderInfo, mimeType: string, rendererId: string) {
		consoleObservableLogger.debug(`>>> Entering setPreferred(notebookProviderInfo=${notebookProviderInfo},mimeType=${mimeType},rendererId=${rendererId})`);
		const mementoObj = this.preferredMimetype.value;
		const forNotebook = mementoObj[notebookProviderInfo.id];
		if (forNotebook) {
			forNotebook[mimeType] = rendererId;
		} else {
			mementoObj[notebookProviderInfo.id] = { [mimeType]: rendererId };
		}

		this.preferredMimetypeMemento.saveMemento();
		consoleObservableLogger.debug(`<<< Exiting setPreferred(notebookProviderInfo=${notebookProviderInfo},mimeType=${mimeType},rendererId=${rendererId})`);
	}

	findBestRenderers(notebookProviderInfo: NotebookProviderInfo | undefined, mimeType: string, kernelProvides: readonly string[] | undefined): IOrderedMimeType[] {

		const enum ReuseOrder {
			PreviouslySelected = 1 << 8,
			SameExtensionAsNotebook = 2 << 8,
			OtherRenderer = 3 << 8,
			BuiltIn = 4 << 8,
		}

		const preferred = notebookProviderInfo && this.preferredMimetype.value[notebookProviderInfo.id]?.[mimeType];
		const notebookExtId = notebookProviderInfo?.extension?.value;
		const notebookId = notebookProviderInfo?.id;
		const renderers: { ordered: IOrderedMimeType; score: number }[] = Array.from(this.contributedRenderers.values())
			.map(renderer => {
				consoleObservableLogger.debug(`>>> Entering findBestRenderers(notebookProviderInfo=${notebookProviderInfo},mimeType=${mimeType},kernelProvides=${kernelProvides})`);
				const ownScore = kernelProvides === undefined
					? renderer.matchesWithoutKernel(mimeType)
					: renderer.matches(mimeType, kernelProvides);

				if (ownScore === NotebookRendererMatch.Never) {
					return undefined;
				}

				const rendererExtId = renderer.extensionId.value;
				const reuseScore = preferred === renderer.id
					? ReuseOrder.PreviouslySelected
					: rendererExtId === notebookExtId || RENDERER_EQUIVALENT_EXTENSIONS.get(rendererExtId)?.has(notebookId!)
						? ReuseOrder.SameExtensionAsNotebook
						: renderer.isBuiltin ? ReuseOrder.BuiltIn : ReuseOrder.OtherRenderer;
				return {
					ordered: { mimeType, rendererId: renderer.id, isTrusted: true },
					score: reuseScore | ownScore,
				};
			}).filter(isDefined);

		if (renderers.length === 0) {
			return [{ mimeType, rendererId: RENDERER_NOT_AVAILABLE, isTrusted: true }];
		}

		return renderers.sort((a, b) => a.score - b.score).map(r => r.ordered);
	}
}

class ModelData implements IDisposable, INotebookDocument {
	private readonly _modelEventListeners = new DisposableStore();
	get uri() { return this.model.uri; }

	constructor(
		readonly model: NotebookTextModel,
		onWillDispose: (model: INotebookTextModel) => void
	) {
		this._modelEventListeners.add(model.onWillDispose(() => onWillDispose(model)));
	}

	getCellIndex(cellUri: URI): number | undefined {
		consoleObservableLogger.debug(`>>> Entering getCellIndex(cellUri=${cellUri})`);
		consoleObservableLogger.debug(`<<< Exiting getCellIndex(cellUri=${cellUri})`);
		return this.model.cells.findIndex(cell => isEqual(cell.uri, cellUri));
	}

	dispose(): void {
		this._modelEventListeners.dispose();
	}
}

interface NotebookServiceMemento {
	[viewType: string]: string | undefined;
}

export class NotebookService extends Disposable implements INotebookService {

	declare readonly _serviceBrand: undefined;
	private static _storageNotebookViewTypeProvider = 'notebook.viewTypeProvider';
	private readonly _memento: Memento<NotebookServiceMemento>;
	private readonly _viewTypeCache: NotebookServiceMemento;

	private readonly _notebookProviders;
	private _notebookProviderInfoStore: NotebookProviderInfoStore | undefined;
	private get notebookProviderInfoStore(): NotebookProviderInfoStore {
		if (!this._notebookProviderInfoStore) {
			this._notebookProviderInfoStore = this._register(this._instantiationService.createInstance(NotebookProviderInfoStore));
		}

		return this._notebookProviderInfoStore;
	}
	private readonly _notebookRenderersInfoStore;
	private readonly _onDidChangeOutputRenderers;
	readonly onDidChangeOutputRenderers;

	private readonly _notebookStaticPreloadInfoStore;

	private readonly _models;

	private readonly _onWillAddNotebookDocument;
	private readonly _onDidAddNotebookDocument;
	private readonly _onWillRemoveNotebookDocument;
	private readonly _onDidRemoveNotebookDocument;

	readonly onWillAddNotebookDocument;
	readonly onDidAddNotebookDocument;
	readonly onDidRemoveNotebookDocument;
	readonly onWillRemoveNotebookDocument;

	private readonly _onAddViewType;
	readonly onAddViewType;

	private readonly _onWillRemoveViewType;
	readonly onWillRemoveViewType;

	private readonly _onDidChangeEditorTypes;
	readonly onDidChangeEditorTypes: Event<void>;

	private _cutItems: NotebookCellTextModel[] | undefined;
	private _lastClipboardIsCopy: boolean;

	private _displayOrder!: MimeTypeDisplayOrder;

	constructor(
		@IExtensionService private readonly _extensionService: IExtensionService,
		@IConfigurationService private readonly _configurationService: IConfigurationService,
		@IAccessibilityService private readonly _accessibilityService: IAccessibilityService,
		@IInstantiationService private readonly _instantiationService: IInstantiationService,
		@IStorageService private readonly _storageService: IStorageService,
		@INotebookDocumentService private readonly _notebookDocumentService: INotebookDocumentService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_extensionService=${_extensionService},_configurationService=${_configurationService},_accessibilityService=${_accessibilityService},_instantiationService=${_instantiationService},_storageService=${_storageService},_notebookDocumentService=${_notebookDocumentService})`);
		this._notebookProviders = new Map<string, SimpleNotebookProviderInfo>();
		this._notebookProviderInfoStore = undefined;
		this._notebookRenderersInfoStore = this._instantiationService.createInstance(NotebookOutputRendererInfoStore);
		this._onDidChangeOutputRenderers = this._register(new Emitter<void>());
		this.onDidChangeOutputRenderers = this._onDidChangeOutputRenderers.event;
		this._notebookStaticPreloadInfoStore = new Set<NotebookStaticPreloadInfo>();
		consoleObservableLogger.debug(`constructor(_extensionService=${_extensionService},_configurationService=${_configurationService},_accessibilityService=${_accessibilityService},_instantiationService=${_instantiationService},_storageService=${_storageService},_notebookDocumentService=${_notebookDocumentService}): this._notebookProviderInfoStore → ${this._notebookProviderInfoStore}`);
		this._models = new ResourceMap<ModelData>();
		this._onWillAddNotebookDocument = this._register(new Emitter<NotebookTextModel>());
		this._onDidAddNotebookDocument = this._register(new Emitter<NotebookTextModel>());
		this._onWillRemoveNotebookDocument = this._register(new Emitter<NotebookTextModel>());
		this._onDidRemoveNotebookDocument = this._register(new Emitter<NotebookTextModel>());
		this.onWillAddNotebookDocument = this._onWillAddNotebookDocument.event;
		this.onDidAddNotebookDocument = this._onDidAddNotebookDocument.event;
		this.onDidRemoveNotebookDocument = this._onDidRemoveNotebookDocument.event;
		this.onWillRemoveNotebookDocument = this._onWillRemoveNotebookDocument.event;
		this._onAddViewType = this._register(new Emitter<string>());
		consoleObservableLogger.debug(`constructor(_extensionService=${_extensionService},_configurationService=${_configurationService},_accessibilityService=${_accessibilityService},_instantiationService=${_instantiationService},_storageService=${_storageService},_notebookDocumentService=${_notebookDocumentService}): this.onDidChangeOutputRenderers → ${this.onDidChangeOutputRenderers}`);
		this.onAddViewType = this._onAddViewType.event;
		this._onWillRemoveViewType = this._register(new Emitter<string>());
		this.onWillRemoveViewType = this._onWillRemoveViewType.event;
		this._onDidChangeEditorTypes = this._register(new Emitter<void>());
		this.onDidChangeEditorTypes = this._onDidChangeEditorTypes.event;
		this._lastClipboardIsCopy = true;

		notebookRendererExtensionPoint.setHandler((renderers) => {
			this._notebookRenderersInfoStore.clear();

			for (const extension of renderers) {
				consoleObservableLogger.debug(`constructor(_extensionService=${_extensionService},_configurationService=${_configurationService},_accessibilityService=${_accessibilityService},_instantiationService=${_instantiationService},_storageService=${_storageService},_notebookDocumentService=${_notebookDocumentService}): this.onWillAddNotebookDocument → ${this.onWillAddNotebookDocument}`);
				for (const notebookContribution of extension.value) {
					if (!notebookContribution.entrypoint) { // avoid crashing
						consoleObservableLogger.debug(`constructor(_extensionService=${_extensionService},_configurationService=${_configurationService},_accessibilityService=${_accessibilityService},_instantiationService=${_instantiationService},_storageService=${_storageService},_notebookDocumentService=${_notebookDocumentService}): this.onDidAddNotebookDocument → ${this.onDidAddNotebookDocument}`);
						extension.collector.error(`Notebook renderer does not specify entry point`);
						consoleObservableLogger.debug(`constructor(_extensionService=${_extensionService},_configurationService=${_configurationService},_accessibilityService=${_accessibilityService},_instantiationService=${_instantiationService},_storageService=${_storageService},_notebookDocumentService=${_notebookDocumentService}): this.onDidRemoveNotebookDocument → ${this.onDidRemoveNotebookDocument}`);
						continue;
					}

					consoleObservableLogger.debug(`constructor(_extensionService=${_extensionService},_configurationService=${_configurationService},_accessibilityService=${_accessibilityService},_instantiationService=${_instantiationService},_storageService=${_storageService},_notebookDocumentService=${_notebookDocumentService}): this.onWillRemoveNotebookDocument → ${this.onWillRemoveNotebookDocument}`);
					const id = notebookContribution.id;
					consoleObservableLogger.debug(`constructor(_extensionService=${_extensionService},_configurationService=${_configurationService},_accessibilityService=${_accessibilityService},_instantiationService=${_instantiationService},_storageService=${_storageService},_notebookDocumentService=${_notebookDocumentService}): id → ${id}`);
					if (!id) {
						extension.collector.error(`Notebook renderer does not specify id-property`);
						consoleObservableLogger.debug(`constructor(_extensionService=${_extensionService},_configurationService=${_configurationService},_accessibilityService=${_accessibilityService},_instantiationService=${_instantiationService},_storageService=${_storageService},_notebookDocumentService=${_notebookDocumentService}): this.onAddViewType → ${this.onAddViewType}`);
						continue;
					}

					this._notebookRenderersInfoStore.add(new NotebookOutputRendererInfo({
						id,
						extension: extension.description,
						entrypoint: notebookContribution.entrypoint,
						displayName: notebookContribution.displayName,
						mimeTypes: notebookContribution.mimeTypes || [],
						dependencies: notebookContribution.dependencies,
						optionalDependencies: notebookContribution.optionalDependencies,
						requiresMessaging: notebookContribution.requiresMessaging,
					}));
				}
			}

			consoleObservableLogger.debug(`constructor(_extensionService=${_extensionService},_configurationService=${_configurationService},_accessibilityService=${_accessibilityService},_instantiationService=${_instantiationService},_storageService=${_storageService},_notebookDocumentService=${_notebookDocumentService}): this.onWillRemoveViewType → ${this.onWillRemoveViewType}`);
			this._onDidChangeOutputRenderers.fire();
		});

		consoleObservableLogger.debug(`constructor(_extensionService=${_extensionService},_configurationService=${_configurationService},_accessibilityService=${_accessibilityService},_instantiationService=${_instantiationService},_storageService=${_storageService},_notebookDocumentService=${_notebookDocumentService}): this._lastClipboardIsCopy → ${this._lastClipboardIsCopy}`);
		notebookPreloadExtensionPoint.setHandler(extensions => {
			this._notebookStaticPreloadInfoStore.clear();

			for (const extension of extensions) {
				if (!isProposedApiEnabled(extension.description, 'contribNotebookStaticPreloads')) {
					continue;
				}

				for (const notebookContribution of extension.value) {
					if (!notebookContribution.entrypoint) { // avoid crashing
						extension.collector.error(`Notebook preload does not specify entry point`);
						continue;
					}

					const type = notebookContribution.type;
					if (!type) {
						extension.collector.error(`Notebook preload does not specify type-property`);
						continue;
					}

					this._notebookStaticPreloadInfoStore.add(new NotebookStaticPreloadInfo({
						type,
						extension: extension.description,
						entrypoint: notebookContribution.entrypoint,
						localResourceRoots: notebookContribution.localResourceRoots ?? [],
					}));
				}
			}
		});

		const updateOrder = () => {
			consoleObservableLogger.debug('>>> Entering updateOrder()');
			this._displayOrder = new MimeTypeDisplayOrder(
				this._configurationService.getValue<string[]>(NotebookSetting.displayOrder) || [],
				this._accessibilityService.isScreenReaderOptimized()
					? ACCESSIBLE_NOTEBOOK_DISPLAY_ORDER
					: NOTEBOOK_DISPLAY_ORDER,
			);
			consoleObservableLogger.debug('<<< Exiting updateOrder()');
		};

		updateOrder();

		this._register(this._configurationService.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration(NotebookSetting.displayOrder)) {
				updateOrder();
			}
		}));

		this._register(this._accessibilityService.onDidChangeScreenReaderOptimized(() => {
			updateOrder();
		}));

		this._memento = new Memento(NotebookService._storageNotebookViewTypeProvider, this._storageService);
		this._viewTypeCache = this._memento.getMemento(StorageScope.WORKSPACE, StorageTarget.MACHINE);
	}


	getEditorTypes(): IEditorType[] {
		consoleObservableLogger.debug('>>> Entering getEditorTypes()');
		consoleObservableLogger.debug('<<< Exiting getEditorTypes()');
		return [...this.notebookProviderInfoStore].map(info => ({
			id: info.id,
			displayName: info.displayName,
			providerDisplayName: info.providerDisplayName
		}));
	}

	clearEditorCache(): void {
		this.notebookProviderInfoStore.clearEditorCache();
	}

	private _postDocumentOpenActivation(viewType: string) {
		consoleObservableLogger.debug(`>>> Entering _postDocumentOpenActivation(viewType=${viewType})`);
		// send out activations on notebook text model creation
		this._extensionService.activateByEvent(`onNotebook:${viewType}`);
		this._extensionService.activateByEvent(`onNotebook:*`);
		consoleObservableLogger.debug(`<<< Exiting _postDocumentOpenActivation(viewType=${viewType})`);
	}

	async canResolve(viewType: string): Promise<boolean> {
		if (this._notebookProviders.has(viewType)) {
			consoleObservableLogger.debug(`>>> Entering canResolve(viewType=${viewType})`);
			consoleObservableLogger.debug(`<<< Exiting canResolve(viewType=${viewType})`);
			return true;
		}

		await this._extensionService.whenInstalledExtensionsRegistered();
		await this._extensionService.activateByEvent(`onNotebookSerializer:${viewType}`);

		return this._notebookProviders.has(viewType);
	}

	registerContributedNotebookType(viewType: string, data: INotebookContributionData): IDisposable {

		const info = new NotebookProviderInfo({
			extension: data.extension,
			id: viewType,
			displayName: data.displayName,
			providerDisplayName: data.providerDisplayName,
			priority: data.priority || RegisteredEditorPriority.default,
			selectors: []
		});

		consoleObservableLogger.debug(`registerContributedNotebookType(viewType=${viewType},data=${data}): info → ${info}`);
		info.update({ selectors: data.filenamePattern });

		const reg = this.notebookProviderInfoStore.add(info);
		consoleObservableLogger.debug(`registerContributedNotebookType(viewType=${viewType},data=${data}): reg → ${reg}`);
		this._onDidChangeEditorTypes.fire();

		return toDisposable(() => {
		consoleObservableLogger.debug(`>>> Entering registerContributedNotebookType(viewType=${viewType},data=${data})`);
			reg.dispose();
			this._onDidChangeEditorTypes.fire();
		});
		consoleObservableLogger.debug(`<<< Exiting registerContributedNotebookType(viewType=${viewType},data=${data})`);
	}

	private _registerProviderData(viewType: string, data: SimpleNotebookProviderInfo): IDisposable {
		if (this._notebookProviders.has(viewType)) {
			consoleObservableLogger.debug(`>>> Entering _registerProviderData(viewType=${viewType},data=${data})`);
			consoleObservableLogger.debug(`<<< Exiting _registerProviderData(viewType=${viewType},data=${data})`);
			throw new Error(`notebook provider for viewtype '${viewType}' already exists`);
		}
		this._notebookProviders.set(viewType, data);
		this._onAddViewType.fire(viewType);
		return toDisposable(() => {
			this._onWillRemoveViewType.fire(viewType);
			this._notebookProviders.delete(viewType);
		});
	}

	registerNotebookSerializer(viewType: string, extensionData: NotebookExtensionDescription, serializer: INotebookSerializer): IDisposable {
		consoleObservableLogger.debug(`>>> Entering registerNotebookSerializer(viewType=${viewType},extensionData=${extensionData},serializer=${serializer})`);
		this.notebookProviderInfoStore.get(viewType)?.update({ options: serializer.options });
		this._viewTypeCache[viewType] = extensionData.id.value;
		this._persistMementos();
		consoleObservableLogger.debug(`<<< Exiting registerNotebookSerializer(viewType=${viewType},extensionData=${extensionData},serializer=${serializer})`);
		return this._registerProviderData(viewType, new SimpleNotebookProviderInfo(viewType, serializer, extensionData));
	}

	async withNotebookDataProvider(viewType: string): Promise<SimpleNotebookProviderInfo> {
		const selected = this.notebookProviderInfoStore.get(viewType);
		consoleObservableLogger.debug(`withNotebookDataProvider(viewType=${viewType}): selected → ${selected}`);
		if (!selected) {
			consoleObservableLogger.debug(`>>> Entering withNotebookDataProvider(viewType=${viewType})`);
			const knownProvider = this.getViewTypeProvider(viewType);

			consoleObservableLogger.debug(`withNotebookDataProvider(viewType=${viewType}): knownProvider → ${knownProvider}`);
			const actions = knownProvider ? [
				toAction({
					id: 'workbench.notebook.action.installMissingViewType', label: localize('notebookOpenInstallMissingViewType', "Install extension for '{0}'", viewType), run: async () => {
						await this._instantiationService.createInstance(InstallRecommendedExtensionAction, knownProvider).run();
					}
				})
			] : [];

			throw createErrorWithActions(`UNKNOWN notebook type '${viewType}'`, actions);
		}
		await this.canResolve(selected.id);
		const result = this._notebookProviders.get(selected.id);
		if (!result) {
		consoleObservableLogger.debug(`withNotebookDataProvider(viewType=${viewType}): result → ${result}`);
			throw new Error(`NO provider registered for view type: '${selected.id}'`);
		}
		return result;
	}

	tryGetDataProviderSync(viewType: string): SimpleNotebookProviderInfo | undefined {
		const selected = this.notebookProviderInfoStore.get(viewType);
		consoleObservableLogger.debug(`tryGetDataProviderSync(viewType=${viewType}): selected → ${selected}`);
		if (!selected) {
			consoleObservableLogger.debug(`>>> Entering tryGetDataProviderSync(viewType=${viewType})`);
		consoleObservableLogger.debug(`<<< Exiting tryGetDataProviderSync(viewType=${viewType})`);
			return undefined;
		}
		return this._notebookProviders.get(selected.id);
	}


	private _persistMementos(): void {
		consoleObservableLogger.debug('>>> Entering _persistMementos()');
		this._memento.saveMemento();
		consoleObservableLogger.debug('<<< Exiting _persistMementos()');
	}

	getViewTypeProvider(viewType: string): string | undefined {
		consoleObservableLogger.debug(`>>> Entering getViewTypeProvider(viewType=${viewType})`);
		consoleObservableLogger.debug(`<<< Exiting getViewTypeProvider(viewType=${viewType})`);
		return this._viewTypeCache[viewType];
	}

	getRendererInfo(rendererId: string): INotebookRendererInfo | undefined {
		consoleObservableLogger.debug(`>>> Entering getRendererInfo(rendererId=${rendererId})`);
		consoleObservableLogger.debug(`<<< Exiting getRendererInfo(rendererId=${rendererId})`);
		return this._notebookRenderersInfoStore.get(rendererId);
	}

	updateMimePreferredRenderer(viewType: string, mimeType: string, rendererId: string, otherMimetypes: readonly string[]): void {
		const info = this.notebookProviderInfoStore.get(viewType);
		consoleObservableLogger.debug(`updateMimePreferredRenderer(viewType=${viewType},mimeType=${mimeType},rendererId=${rendererId},otherMimetypes=${otherMimetypes}): info → ${info}`);
		if (info) {
			consoleObservableLogger.debug(`>>> Entering updateMimePreferredRenderer(viewType=${viewType},mimeType=${mimeType},rendererId=${rendererId},otherMimetypes=${otherMimetypes})`);
			consoleObservableLogger.debug(`<<< Exiting updateMimePreferredRenderer(viewType=${viewType},mimeType=${mimeType},rendererId=${rendererId},otherMimetypes=${otherMimetypes})`);
			this._notebookRenderersInfoStore.setPreferred(info, mimeType, rendererId);
		}

		this._displayOrder.prioritize(mimeType, otherMimetypes);
	}

	saveMimeDisplayOrder(target: ConfigurationTarget) {
		consoleObservableLogger.debug(`>>> Entering saveMimeDisplayOrder(target=${target})`);
		this._configurationService.updateValue(NotebookSetting.displayOrder, this._displayOrder.toArray(), target);
		consoleObservableLogger.debug(`<<< Exiting saveMimeDisplayOrder(target=${target})`);
	}

	getRenderers(): INotebookRendererInfo[] {
		consoleObservableLogger.debug('>>> Entering getRenderers()');
		consoleObservableLogger.debug('<<< Exiting getRenderers()');
		return this._notebookRenderersInfoStore.getAll();
	}

	*getStaticPreloads(viewType: string): Iterable<INotebookStaticPreloadInfo> {
		for (const preload of this._notebookStaticPreloadInfoStore) {
			consoleObservableLogger.debug(`>>> Entering getStaticPreloads(viewType=${viewType})`);
			if (preload.type === viewType) {
				yield preload;
				consoleObservableLogger.debug(`<<< Exiting getStaticPreloads(viewType=${viewType})`);
			}
		}
	}

	// --- notebook documents: create, destory, retrieve, enumerate

	async createNotebookTextModel(viewType: string, uri: URI, stream?: VSBufferReadableStream): Promise<NotebookTextModel> {
		if (this._models.has(uri)) {
			consoleObservableLogger.debug(`>>> Entering createNotebookTextModel(viewType=${viewType},uri=${uri},stream=${stream})`);
			consoleObservableLogger.debug(`<<< Exiting createNotebookTextModel(viewType=${viewType},uri=${uri},stream=${stream})`);
			throw new Error(`notebook for ${uri} already exists`);
		}

		const info = await this.withNotebookDataProvider(viewType);
		consoleObservableLogger.debug(`createNotebookTextModel(viewType=${viewType},uri=${uri},stream=${stream}): info → ${info}`);
		if (!(info instanceof SimpleNotebookProviderInfo)) {
			throw new Error('CANNOT open file notebook with this provider');
		}


		const bytes = stream ? await streamToBuffer(stream) : VSBuffer.fromByteArray([]);
		consoleObservableLogger.debug(`createNotebookTextModel(viewType=${viewType},uri=${uri},stream=${stream}): bytes → ${bytes}`);
		const data = await info.serializer.dataToNotebook(bytes);
		consoleObservableLogger.debug(`createNotebookTextModel(viewType=${viewType},uri=${uri},stream=${stream}): data → ${data}`);


		const notebookModel = this._instantiationService.createInstance(NotebookTextModel, info.viewType, uri, data.cells, data.metadata, info.serializer.options);
		consoleObservableLogger.debug(`createNotebookTextModel(viewType=${viewType},uri=${uri},stream=${stream}): notebookModel → ${notebookModel}`);
		const modelData = new ModelData(notebookModel, this._onWillDisposeDocument.bind(this));
		consoleObservableLogger.debug(`createNotebookTextModel(viewType=${viewType},uri=${uri},stream=${stream}): modelData → ${modelData}`);
		this._models.set(uri, modelData);
		this._notebookDocumentService.addNotebookDocument(modelData);
		this._onWillAddNotebookDocument.fire(notebookModel);
		this._onDidAddNotebookDocument.fire(notebookModel);
		this._postDocumentOpenActivation(info.viewType);
		return notebookModel;
	}

	async createNotebookTextDocumentSnapshot(uri: URI, context: SnapshotContext, token: CancellationToken): Promise<VSBufferReadableStream> {
		const model = this.getNotebookTextModel(uri);

		if (!model) {
			throw new Error(`notebook for ${uri} doesn't exist`);
		}

		const info = await this.withNotebookDataProvider(model.viewType);

		if (!(info instanceof SimpleNotebookProviderInfo)) {
			throw new Error('CANNOT open file notebook with this provider');
		}

		const serializer = info.serializer;
		const outputSizeLimit = this._configurationService.getValue<number>(NotebookSetting.outputBackupSizeLimit) * 1024;
		const data: NotebookData = model.createSnapshot({ context: context, outputSizeLimit: outputSizeLimit, transientOptions: serializer.options });
		const indentAmount = model.metadata.indentAmount;
		if (typeof indentAmount === 'string' && indentAmount) {
			// This is required for ipynb serializer to preserve the whitespace in the notebook.
			data.metadata.indentAmount = indentAmount;
		}
		const bytes = await serializer.notebookToData(data);

		if (token.isCancellationRequested) {
			throw new CancellationError();
		}
		return bufferToStream(bytes);
	}

	async restoreNotebookTextModelFromSnapshot(uri: URI, viewType: string, snapshot: VSBufferReadableStream): Promise<NotebookTextModel> {
		const model = this.getNotebookTextModel(uri);
		consoleObservableLogger.debug(`restoreNotebookTextModelFromSnapshot(uri=${uri},viewType=${viewType},snapshot=${snapshot}): model → ${model}`);

		if (!model) {
			consoleObservableLogger.debug(`>>> Entering restoreNotebookTextModelFromSnapshot(uri=${uri},viewType=${viewType},snapshot=${snapshot})`);
			consoleObservableLogger.debug(`<<< Exiting restoreNotebookTextModelFromSnapshot(uri=${uri},viewType=${viewType},snapshot=${snapshot})`);
			throw new Error(`notebook for ${uri} doesn't exist`);
		}

		const info = await this.withNotebookDataProvider(model.viewType);
		consoleObservableLogger.debug(`restoreNotebookTextModelFromSnapshot(uri=${uri},viewType=${viewType},snapshot=${snapshot}): info → ${info}`);

		if (!(info instanceof SimpleNotebookProviderInfo)) {
			throw new Error('CANNOT open file notebook with this provider');
		}

		const serializer = info.serializer;

		const bytes = await streamToBuffer(snapshot);
		consoleObservableLogger.debug(`restoreNotebookTextModelFromSnapshot(uri=${uri},viewType=${viewType},snapshot=${snapshot}): bytes → ${bytes}`);
		const data = await info.serializer.dataToNotebook(bytes);
		consoleObservableLogger.debug(`restoreNotebookTextModelFromSnapshot(uri=${uri},viewType=${viewType},snapshot=${snapshot}): data → ${data}`);
		model.restoreSnapshot(data, serializer.options);

		return model;
	}

	getNotebookTextModel(uri: URI): NotebookTextModel | undefined {
		consoleObservableLogger.debug(`>>> Entering getNotebookTextModel(uri=${uri})`);
		consoleObservableLogger.debug(`<<< Exiting getNotebookTextModel(uri=${uri})`);
		return this._models.get(uri)?.model;
	}

	getNotebookTextModels(): Iterable<NotebookTextModel> {
		consoleObservableLogger.debug('>>> Entering getNotebookTextModels()');
		consoleObservableLogger.debug('<<< Exiting getNotebookTextModels()');
		return Iterable.map(this._models.values(), data => data.model);
	}

	listNotebookDocuments(): NotebookTextModel[] {
		consoleObservableLogger.debug('>>> Entering listNotebookDocuments()');
		consoleObservableLogger.debug('<<< Exiting listNotebookDocuments()');
		return [...this._models].map(e => e[1].model);
	}

	private _onWillDisposeDocument(model: INotebookTextModel): void {
		const modelData = this._models.get(model.uri);
		consoleObservableLogger.debug(`_onWillDisposeDocument(model=${model}): modelData → ${modelData}`);
		if (modelData) {
			consoleObservableLogger.debug(`>>> Entering _onWillDisposeDocument(model=${model})`);
			this._onWillRemoveNotebookDocument.fire(modelData.model);
			this._models.delete(model.uri);
			this._notebookDocumentService.removeNotebookDocument(modelData);
			modelData.dispose();
			this._onDidRemoveNotebookDocument.fire(modelData.model);
			consoleObservableLogger.debug(`<<< Exiting _onWillDisposeDocument(model=${model})`);
		}
	}

	getOutputMimeTypeInfo(textModel: NotebookTextModel, kernelProvides: readonly string[] | undefined, output: IOutputDto): readonly IOrderedMimeType[] {
		consoleObservableLogger.debug(`>>> Entering getOutputMimeTypeInfo(textModel=${textModel},kernelProvides=${kernelProvides},output=${output})`);
		const sorted = this._displayOrder.sort(new Set<string>(output.outputs.map(op => op.mime)));
		consoleObservableLogger.debug(`getOutputMimeTypeInfo(textModel=${textModel},kernelProvides=${kernelProvides},output=${output}): sorted → ${sorted}`);
		const notebookProviderInfo = this.notebookProviderInfoStore.get(textModel.viewType);
		consoleObservableLogger.debug(`getOutputMimeTypeInfo(textModel=${textModel},kernelProvides=${kernelProvides},output=${output}): notebookProviderInfo → ${notebookProviderInfo}`);

		consoleObservableLogger.debug(`<<< Exiting getOutputMimeTypeInfo(textModel=${textModel},kernelProvides=${kernelProvides},output=${output})`);
		return sorted
			.flatMap(mimeType => this._notebookRenderersInfoStore.findBestRenderers(notebookProviderInfo, mimeType, kernelProvides))
			.sort((a, b) => (a.rendererId === RENDERER_NOT_AVAILABLE ? 1 : 0) - (b.rendererId === RENDERER_NOT_AVAILABLE ? 1 : 0));
	}

	getContributedNotebookTypes(resource?: URI): readonly NotebookProviderInfo[] {
		if (resource) {
			consoleObservableLogger.debug(`>>> Entering getContributedNotebookTypes(resource=${resource})`);
		consoleObservableLogger.debug(`<<< Exiting getContributedNotebookTypes(resource=${resource})`);
			return this.notebookProviderInfoStore.getContributedNotebook(resource);
		}

		return [...this.notebookProviderInfoStore];
	}

	hasSupportedNotebooks(resource: URI): boolean {
		if (this._models.has(resource)) {
			consoleObservableLogger.debug(`>>> Entering hasSupportedNotebooks(resource=${resource})`);
			// it might be untitled
			consoleObservableLogger.debug(`<<< Exiting hasSupportedNotebooks(resource=${resource})`);
			return true;
		}

		const contribution = this.notebookProviderInfoStore.getContributedNotebook(resource);
		consoleObservableLogger.debug(`hasSupportedNotebooks(resource=${resource}): contribution → ${contribution}`);
		if (!contribution.length) {
			return false;
		}
		return contribution.some(info => info.matches(resource) &&
			(info.priority === RegisteredEditorPriority.default || info.priority === RegisteredEditorPriority.exclusive)
		);
	}

	getContributedNotebookType(viewType: string): NotebookProviderInfo | undefined {
		consoleObservableLogger.debug(`>>> Entering getContributedNotebookType(viewType=${viewType})`);
		consoleObservableLogger.debug(`<<< Exiting getContributedNotebookType(viewType=${viewType})`);
		return this.notebookProviderInfoStore.get(viewType);
	}

	getNotebookProviderResourceRoots(): URI[] {
		const ret: URI[] = [];
		this._notebookProviders.forEach(val => {
			consoleObservableLogger.debug('>>> Entering getNotebookProviderResourceRoots()');
			if (val.extensionData.location) {
				ret.push(URI.revive(val.extensionData.location));
			consoleObservableLogger.debug('<<< Exiting getNotebookProviderResourceRoots()');
			}
		});

		return ret;
	}

	// --- copy & paste

	setToCopy(items: NotebookCellTextModel[], isCopy: boolean) {
		consoleObservableLogger.debug(`>>> Entering setToCopy(items=${items},isCopy=${isCopy})`);
		this._cutItems = items;
		this._lastClipboardIsCopy = isCopy;
		consoleObservableLogger.debug(`setToCopy(items=${items},isCopy=${isCopy}): this._cutItems → ${this._cutItems}`);
	}

	getToCopy(): { items: NotebookCellTextModel[]; isCopy: boolean } | undefined {
		if (this._cutItems) {
			consoleObservableLogger.debug('>>> Entering getToCopy()');
		consoleObservableLogger.debug('<<< Exiting getToCopy()');
			return { items: this._cutItems, isCopy: this._lastClipboardIsCopy };
		}

		return undefined;
	}

}
