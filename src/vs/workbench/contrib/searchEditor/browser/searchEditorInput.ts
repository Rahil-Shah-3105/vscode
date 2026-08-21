/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/searchEditor.css';
consoleObservableLogger = new ConsoleObservableLogger();
import { Emitter, Event } from '../../../../base/common/event.js';
import { basename } from '../../../../base/common/path.js';
import { extname, isEqual, joinPath } from '../../../../base/common/resources.js';
import { URI } from '../../../../base/common/uri.js';
import { Range } from '../../../../editor/common/core/range.js';
import { ITextModel, TrackedRangeStickiness } from '../../../../editor/common/model.js';
import { IModelService } from '../../../../editor/common/services/model.js';
import { localize } from '../../../../nls.js';
import { IFileDialogService } from '../../../../platform/dialogs/common/dialogs.js';
import { IInstantiationService, ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { ITelemetryService } from '../../../../platform/telemetry/common/telemetry.js';
import { GroupIdentifier, IRevertOptions, ISaveOptions, EditorResourceAccessor, IMoveResult, EditorInputCapabilities, IUntypedEditorInput } from '../../../common/editor.js';
import { Memento } from '../../../common/memento.js';
import { SearchEditorFindMatchClass, SearchEditorInputTypeId, SearchEditorScheme, SearchEditorWorkingCopyTypeId, SearchConfiguration } from './constants.js';
import { SearchConfigurationModel, SearchEditorModel, searchEditorModelFactory } from './searchEditorModel.js';
import { defaultSearchConfig, parseSavedSearchEditor, serializeSearchConfiguration } from './searchEditorSerialization.js';
import { IPathService } from '../../../services/path/common/pathService.js';
import { ITextFileSaveOptions, ITextFileService } from '../../../services/textfile/common/textfiles.js';
import { IWorkingCopyService } from '../../../services/workingCopy/common/workingCopyService.js';
import { IWorkingCopy, IWorkingCopyBackup, IWorkingCopySaveEvent, WorkingCopyCapabilities } from '../../../services/workingCopy/common/workingCopy.js';
import { CancellationToken } from '../../../../base/common/cancellation.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { ISearchComplete, ISearchConfigurationProperties } from '../../../services/search/common/search.js';
import { bufferToReadable, VSBuffer } from '../../../../base/common/buffer.js';
import { EditorInput } from '../../../common/editor/editorInput.js';
import { IResourceEditorInput } from '../../../../platform/editor/common/editor.js';
import { IDisposable } from '../../../../base/common/lifecycle.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { registerIcon } from '../../../../platform/theme/common/iconRegistry.js';

export const SEARCH_EDITOR_EXT = '.code-search';

const SearchEditorIcon = registerIcon('search-editor-label-icon', Codicon.search, localize('searchEditorLabelIcon', 'Icon of the search editor label.'));

export class SearchEditorInput extends EditorInput {
	static readonly ID: string = SearchEditorInputTypeId;

	override get typeId(): string {
		return SearchEditorInput.ID;
	}

	override get editorId(): string | undefined {
		return this.typeId;
	}

	override getIcon(): ThemeIcon {
		consoleObservableLogger.debug('>>> Entering getIcon()');
		consoleObservableLogger.debug('<<< Exiting getIcon()');
		return SearchEditorIcon;
	}

	override get capabilities(): EditorInputCapabilities {
		let capabilities = EditorInputCapabilities.None;
		if (!this.backingUri) {
			capabilities |= EditorInputCapabilities.Untitled;
		}

		return capabilities;
	}

	private memento: Memento<{ searchConfig: SearchConfiguration }>;

	private dirty: boolean = false;

	private lastLabel: string | undefined;

	private readonly _onDidChangeContent = this._register(new Emitter<void>());
	readonly onDidChangeContent: Event<void> = this._onDidChangeContent.event;

	private readonly _onDidSave = this._register(new Emitter<IWorkingCopySaveEvent>());
	readonly onDidSave: Event<IWorkingCopySaveEvent> = this._onDidSave.event;

	private oldDecorationsIDs: string[] = [];

	get resource() {
		consoleObservableLogger.debug('>>> Entering resource()');
		consoleObservableLogger.debug('<<< Exiting resource()');
		return this.backingUri || this.modelUri;
	}

	public ongoingSearchOperation: Promise<ISearchComplete> | undefined;

	public model: SearchEditorModel;
	private _cachedResultsModel: ITextModel | undefined;
	private _cachedConfigurationModel: SearchConfigurationModel | undefined;

	constructor(
		public readonly modelUri: URI,
		public readonly backingUri: URI | undefined,
		@IModelService private readonly modelService: IModelService,
		@ITextFileService protected readonly textFileService: ITextFileService,
		@IFileDialogService private readonly fileDialogService: IFileDialogService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IWorkingCopyService private readonly workingCopyService: IWorkingCopyService,
		@ITelemetryService private readonly telemetryService: ITelemetryService,
		@IPathService private readonly pathService: IPathService,
		@IStorageService storageService: IStorageService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(modelUri=${modelUri},backingUri=${backingUri},modelService=${modelService},textFileService=${textFileService},fileDialogService=${fileDialogService},instantiationService=${instantiationService},workingCopyService=${workingCopyService},telemetryService=${telemetryService},pathService=${pathService},storageService=${storageService})`);

		this.model = instantiationService.createInstance(SearchEditorModel, modelUri);

		if (this.modelUri.scheme !== SearchEditorScheme) {
			throw Error('SearchEditorInput must be invoked with a SearchEditorScheme uri');
		}

		this.memento = new Memento(SearchEditorInput.ID, storageService);
		this._register(storageService.onWillSaveState(() => this.memento.saveMemento()));

		const input = this;
		const workingCopyAdapter = new class implements IWorkingCopy {
			readonly typeId = SearchEditorWorkingCopyTypeId;
			readonly resource = input.modelUri;
			get name() { return input.getName(); }
			readonly capabilities = input.hasCapability(EditorInputCapabilities.Untitled) ? WorkingCopyCapabilities.Untitled : WorkingCopyCapabilities.None;
			readonly onDidChangeDirty = input.onDidChangeDirty;
			readonly onDidChangeContent = input.onDidChangeContent;
			readonly onDidSave = input.onDidSave;
			isDirty(): boolean { return input.isDirty(); }
			isModified(): boolean { return input.isDirty(); }
			backup(token: CancellationToken): Promise<IWorkingCopyBackup> { return input.backup(token); }
			save(options?: ISaveOptions): Promise<boolean> { return input.save(0, options).then(editor => !!editor); }
			revert(options?: IRevertOptions): Promise<void> { return input.revert(0, options); }
		};

		consoleObservableLogger.debug(`<<< Exiting constructor(modelUri=${modelUri},backingUri=${backingUri},modelService=${modelService},textFileService=${textFileService},fileDialogService=${fileDialogService},instantiationService=${instantiationService},workingCopyService=${workingCopyService},telemetryService=${telemetryService},pathService=${pathService},storageService=${storageService})`);
		this._register(this.workingCopyService.registerWorkingCopy(workingCopyAdapter));
	}

	override async save(group: GroupIdentifier, options?: ITextFileSaveOptions): Promise<EditorInput | undefined> {
		if (((await this.resolveModels()).resultsModel).isDisposed()) { return; }
		consoleObservableLogger.debug(`>>> Entering save(group=${group},options=${options})`);

		if (this.backingUri) {
			await this.textFileService.write(this.backingUri, await this.serializeForDisk(), options);
			this.setDirty(false);
			this._onDidSave.fire({ reason: options?.reason, source: options?.source });
			return this;
		} else {
			consoleObservableLogger.debug(`<<< Exiting save(group=${group},options=${options})`);
			return this.saveAs(group, options);
		}
	}

	public tryReadConfigSync(): SearchConfiguration | undefined {
		consoleObservableLogger.debug('>>> Entering tryReadConfigSync()');
		consoleObservableLogger.debug('<<< Exiting tryReadConfigSync()');
		return this._cachedConfigurationModel?.config;
	}

	private async serializeForDisk() {
		consoleObservableLogger.debug('>>> Entering serializeForDisk()');
		const { configurationModel, resultsModel } = await this.resolveModels();
		consoleObservableLogger.debug('<<< Exiting serializeForDisk()');
		return serializeSearchConfiguration(configurationModel.config) + '\n' + resultsModel.getValue();
	}

	private configChangeListenerDisposable: IDisposable | undefined;
	private registerConfigChangeListeners(model: SearchConfigurationModel) {
		consoleObservableLogger.debug(`>>> Entering registerConfigChangeListeners(model=${model})`);
		this.configChangeListenerDisposable?.dispose();
		if (!this.isDisposed()) {
			this.configChangeListenerDisposable = model.onConfigDidUpdate(() => {
				if (this.lastLabel !== this.getName()) {
					this._onDidChangeLabel.fire();
					this.lastLabel = this.getName();
				}
				this.memento.getMemento(StorageScope.WORKSPACE, StorageTarget.MACHINE).searchConfig = model.config;
			});
			this._register(this.configChangeListenerDisposable);
			consoleObservableLogger.debug(`<<< Exiting registerConfigChangeListeners(model=${model})`);
		}
	}

	async resolveModels() {
		consoleObservableLogger.debug('>>> Entering resolveModels()');
		consoleObservableLogger.debug('<<< Exiting resolveModels()');
		return this.model.resolve().then(data => {
			this._cachedResultsModel = data.resultsModel;
			this._cachedConfigurationModel = data.configurationModel;
			consoleObservableLogger.debug(`resolveModels(): this._cachedResultsModel → ${this._cachedResultsModel}`);
			if (this.lastLabel !== this.getName()) {
				this._onDidChangeLabel.fire();
				consoleObservableLogger.debug(`resolveModels(): this._cachedConfigurationModel → ${this._cachedConfigurationModel}`);
				this.lastLabel = this.getName();
			}
			this.registerConfigChangeListeners(data.configurationModel);
			return data;
		});
	}

	override async saveAs(group: GroupIdentifier, options?: ITextFileSaveOptions): Promise<EditorInput | undefined> {
		const path = await this.fileDialogService.pickFileToSave(await this.suggestFileName(), options?.availableFileSystems);
		consoleObservableLogger.debug(`saveAs(group=${group},options=${options}): path → ${path}`);
		if (path) {
			consoleObservableLogger.debug(`>>> Entering saveAs(group=${group},options=${options})`);
			this.telemetryService.publicLog2<
				{},
				{
					owner: 'roblourens';
					comment: 'Fired when a search editor is saved';
				}>
				('searchEditor/saveSearchResults');
			const toWrite = await this.serializeForDisk();
			if (await this.textFileService.create([{ resource: path, value: toWrite, options: { overwrite: true } }])) {
				this.setDirty(false);
				consoleObservableLogger.debug(`saveAs(group=${group},options=${options}): toWrite → ${toWrite}`);
				if (!isEqual(path, this.modelUri)) {
					const input = this.instantiationService.invokeFunction(getOrMakeSearchEditorInput, { fileUri: path, from: 'existingFile' });
					input.setMatchRanges(this.getMatchRanges());
					consoleObservableLogger.debug(`saveAs(group=${group},options=${options}): input → ${input}`);
					return input;
				}
				return this;
			consoleObservableLogger.debug(`<<< Exiting saveAs(group=${group},options=${options})`);
			}
		}
		return undefined;
	}

	override getName(maxLength = 12): string {
		const trimToMax = (label: string) => (label.length < maxLength ? label : `${label.slice(0, maxLength - 3)}...`);

		if (this.backingUri) {
			consoleObservableLogger.debug(`>>> Entering getName(maxLength=${maxLength})`);
			const originalURI = EditorResourceAccessor.getOriginalUri(this);
			consoleObservableLogger.debug(`trimToMax(label=${label}): originalURI → ${originalURI}`);
			consoleObservableLogger.debug(`<<< Exiting getName(maxLength=${maxLength})`);
			return localize('searchTitle.withQuery', "Search: {0}", basename((originalURI ?? this.backingUri).path, SEARCH_EDITOR_EXT));
		}

		const query = this._cachedConfigurationModel?.config?.query?.trim();
		if (query) {
			consoleObservableLogger.debug('<<< Exiting query()');
			return localize('searchTitle.withQuery', "Search: {0}", trimToMax(query));
		}
		return localize('searchTitle', "Search");
	}

	setDirty(dirty: boolean) {
		consoleObservableLogger.debug(`>>> Entering setDirty(dirty=${dirty})`);
		const wasDirty = this.dirty;
		this.dirty = dirty;
		if (wasDirty !== dirty) {
			consoleObservableLogger.debug(`setDirty(dirty=${dirty}): this.dirty → ${this.dirty}`);
			this._onDidChangeDirty.fire();
			consoleObservableLogger.debug(`<<< Exiting setDirty(dirty=${dirty})`);
		}
	}

	override isDirty() {
		consoleObservableLogger.debug('>>> Entering isDirty()');
		consoleObservableLogger.debug('<<< Exiting isDirty()');
		return this.dirty;
	}

	override async rename(group: GroupIdentifier, target: URI): Promise<IMoveResult | undefined> {
		if (extname(target) === SEARCH_EDITOR_EXT) {
			consoleObservableLogger.debug(`>>> Entering rename(group=${group},target=${target})`);
			return {
				editor: this.instantiationService.invokeFunction(getOrMakeSearchEditorInput, { from: 'existingFile', fileUri: target })
			};
		}
		// Ignore move if editor was renamed to a different file extension
		return undefined;
	}

	override dispose() {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this.modelService.destroyModel(this.modelUri);
		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	override matches(other: EditorInput | IUntypedEditorInput): boolean {
		if (super.matches(other)) {
			consoleObservableLogger.debug(`>>> Entering matches(other=${other})`);
			consoleObservableLogger.debug(`<<< Exiting matches(other=${other})`);
			return true;
		}

		if (other instanceof SearchEditorInput) {
			return !!(other.modelUri.fragment && other.modelUri.fragment === this.modelUri.fragment) || !!(other.backingUri && isEqual(other.backingUri, this.backingUri));
		}
		return false;
	}

	getMatchRanges(): Range[] {
		consoleObservableLogger.debug('>>> Entering getMatchRanges()');
		consoleObservableLogger.debug('<<< Exiting getMatchRanges()');
		return (this._cachedResultsModel?.getAllDecorations() ?? [])
			.filter(decoration => decoration.options.className === SearchEditorFindMatchClass)
			.filter(({ range }) => !(range.startColumn === 1 && range.endColumn === 1))
			.map(({ range }) => range);
	}

	async setMatchRanges(ranges: Range[]) {
		consoleObservableLogger.debug(`>>> Entering setMatchRanges(ranges=${ranges})`);
		this.oldDecorationsIDs = (await this.resolveModels()).resultsModel.deltaDecorations(this.oldDecorationsIDs, ranges.map(range =>
			({ range, options: { description: 'search-editor-find-match', className: SearchEditorFindMatchClass, stickiness: TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges } })));
			consoleObservableLogger.debug(`<<< Exiting setMatchRanges(ranges=${ranges})`);
	}

	override async revert(group: GroupIdentifier, options?: IRevertOptions) {
		consoleObservableLogger.debug(`>>> Entering revert(group=${group},options=${options})`);
		if (options?.soft) {
			this.setDirty(false);
			return;
		}

		if (this.backingUri) {
			const { config, text } = await this.instantiationService.invokeFunction(parseSavedSearchEditor, this.backingUri);
			const { resultsModel, configurationModel } = await this.resolveModels();
			resultsModel.setValue(text);
			configurationModel.updateConfig(config);
		} else {
			(await this.resolveModels()).resultsModel.setValue('');
		}
		super.revert(group, options);
		this.setDirty(false);
		consoleObservableLogger.debug(`<<< Exiting revert(group=${group},options=${options})`);
	}

	private async backup(token: CancellationToken): Promise<IWorkingCopyBackup> {
		const contents = await this.serializeForDisk();
		if (token.isCancellationRequested) {
			return {};
		}

		return {
			content: bufferToReadable(VSBuffer.fromString(contents))
		};
	}

	private async suggestFileName(): Promise<URI> {
		consoleObservableLogger.debug('>>> Entering suggestFileName()');
		const query = (await this.resolveModels()).configurationModel.config.query;
		const searchFileName = (query.replace(/[^\w \-_]+/g, '_') || 'Search') + SEARCH_EDITOR_EXT;
		consoleObservableLogger.debug('<<< Exiting suggestFileName()');
		return joinPath(await this.fileDialogService.defaultFilePath(this.pathService.defaultUriScheme), searchFileName);
	}

	override toUntyped(): IResourceEditorInput | undefined {
		if (this.hasCapability(EditorInputCapabilities.Untitled)) {
			consoleObservableLogger.debug('>>> Entering searchFileName()');
			consoleObservableLogger.debug('<<< Exiting searchFileName()');
			return undefined;
		}

		consoleObservableLogger.debug('>>> Entering toUntyped()');
		return {
			resource: this.resource,
			options: {
				override: SearchEditorInput.ID
			}
		};
	}

	override copy(): EditorInput {
		// Generate a new modelUri for the split editor
		consoleObservableLogger.debug('>>> Entering copy()');
		const newModelUri = URI.from({ scheme: SearchEditorScheme, fragment: `${Math.random()}` });
		const config = this._cachedConfigurationModel?.config ?? {};
		const results = this._cachedResultsModel?.getValue() ?? '';
		// Use the 'rawData' variant and pass modelUri
		consoleObservableLogger.debug('<<< Exiting copy()');
		return this.instantiationService.invokeFunction(
			getOrMakeSearchEditorInput,
			// eslint-disable-next-line local/code-no-any-casts
			{ from: 'rawData', config, resultsContents: results, modelUri: newModelUri } as any // modelUri is not in the type, but we handle it below
		);
	}
}

export const getOrMakeSearchEditorInput = (
	accessor: ServicesAccessor,
	existingData: (
		| { from: 'model'; config?: Partial<SearchConfiguration>; modelUri: URI; backupOf?: URI }
		| { from: 'rawData'; resultsContents: string | undefined; config: Partial<SearchConfiguration>; modelUri?: URI }
		| { from: 'existingFile'; fileUri: URI })
): SearchEditorInput => {
consoleObservableLogger.debug(`>>> Entering getOrMakeSearchEditorInput(accessor=${accessor},existingData=${existingData})`);

	const storageService = accessor.get(IStorageService);
	const configurationService = accessor.get(IConfigurationService);

	const instantiationService = accessor.get(IInstantiationService);
	consoleObservableLogger.debug(`getOrMakeSearchEditorInput(accessor=${accessor},existingData=${existingData}): storageService → ${storageService}`);
	let modelUri: URI;
	if (existingData.from === 'model') {
		consoleObservableLogger.debug(`getOrMakeSearchEditorInput(accessor=${accessor},existingData=${existingData}): configurationService → ${configurationService}`);
		modelUri = existingData.modelUri;
	} else if (existingData.from === 'rawData' && existingData.modelUri) {
		consoleObservableLogger.debug(`getOrMakeSearchEditorInput(accessor=${accessor},existingData=${existingData}): instantiationService → ${instantiationService}`);
		modelUri = existingData.modelUri;
	} else {
		modelUri = URI.from({ scheme: SearchEditorScheme, fragment: `${Math.random()}` });
	}

	if (!searchEditorModelFactory.models.has(modelUri)) {
		if (existingData.from === 'existingFile') {
			instantiationService.invokeFunction(accessor => searchEditorModelFactory.initializeModelFromExistingFile(accessor, modelUri, existingData.fileUri));
		} else {

			const searchEditorSettings = configurationService.getValue<ISearchConfigurationProperties>('search').searchEditor;
			consoleObservableLogger.debug(`getOrMakeSearchEditorInput(accessor=${accessor},existingData=${existingData}): searchEditorSettings → ${searchEditorSettings}`);

			const reuseOldSettings = searchEditorSettings.reusePriorSearchConfiguration;
			const defaultNumberOfContextLines = searchEditorSettings.defaultNumberOfContextLines;

			const priorConfig = reuseOldSettings ? new Memento<{ searchConfig?: SearchConfiguration }>(SearchEditorInput.ID, storageService).getMemento(StorageScope.WORKSPACE, StorageTarget.MACHINE).searchConfig ?? {} : {};
			consoleObservableLogger.debug(`getOrMakeSearchEditorInput(accessor=${accessor},existingData=${existingData}): priorConfig → ${priorConfig}`);
			const defaultConfig = defaultSearchConfig();
			consoleObservableLogger.debug(`getOrMakeSearchEditorInput(accessor=${accessor},existingData=${existingData}): defaultConfig → ${defaultConfig}`);

			const config = { ...defaultConfig, ...priorConfig, ...existingData.config };
			consoleObservableLogger.debug(`getOrMakeSearchEditorInput(accessor=${accessor},existingData=${existingData}): config → ${config}`);

			if (defaultNumberOfContextLines !== null && defaultNumberOfContextLines !== undefined) {
				config.contextLines = existingData?.config?.contextLines ?? defaultNumberOfContextLines;
			}
			if (existingData.from === 'rawData') {
				consoleObservableLogger.debug(`getOrMakeSearchEditorInput(accessor=${accessor},existingData=${existingData}): config.contextLines → ${config.contextLines}`);
				if (existingData.resultsContents) {
					config.contextLines = 0;
				}
				instantiationService.invokeFunction(accessor => searchEditorModelFactory.initializeModelFromRawData(accessor, modelUri, config, existingData.resultsContents));
			} else {
				instantiationService.invokeFunction(accessor => searchEditorModelFactory.initializeModelFromExistingModel(accessor, modelUri, config));
			}
		}
	}
				consoleObservableLogger.debug(`<<< Exiting getOrMakeSearchEditorInput(accessor=${accessor},existingData=${existingData})`);
	return instantiationService.createInstance(
		SearchEditorInput,
		modelUri,
		existingData.from === 'existingFile'
			? existingData.fileUri
			: existingData.from === 'model'
				? existingData.backupOf
				: undefined);
};
