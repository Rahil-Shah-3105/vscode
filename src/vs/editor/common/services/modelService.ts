/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../base/common/event.js';
import { StringSHA1 } from '../../../base/common/hash.js';
import { Disposable, DisposableStore, IDisposable } from '../../../base/common/lifecycle.js';
import { Schemas } from '../../../base/common/network.js';
import { equals } from '../../../base/common/objects.js';
import * as platform from '../../../base/common/platform.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { URI } from '../../../base/common/uri.js';
import { IConfigurationChangeEvent, IConfigurationService } from '../../../platform/configuration/common/configuration.js';
import { IInstantiationService } from '../../../platform/instantiation/common/instantiation.js';
import { IUndoRedoService, ResourceEditStackSnapshot } from '../../../platform/undoRedo/common/undoRedo.js';
import { clampedInt } from '../config/editorOptions.js';
import { EditOperation, ISingleEditOperation } from '../core/editOperation.js';
import { EDITOR_MODEL_DEFAULTS } from '../core/misc/textModelDefaults.js';
import { Range } from '../core/range.js';
import { ILanguageSelection } from '../languages/language.js';
import { PLAINTEXT_LANGUAGE_ID } from '../languages/modesRegistry.js';
import { DefaultEndOfLine, EndOfLinePreference, EndOfLineSequence, ITextBuffer, ITextBufferFactory, ITextModel, ITextModelCreationOptions } from '../model.js';
import { isEditStackElement } from '../model/editStack.js';
import { TextModel, createTextBuffer } from '../model/textModel.js';
import { EditSources, TextModelEditSource } from '../textModelEditSource.js';
import { IModelLanguageChangedEvent } from '../textModelEvents.js';
import { IModelService } from './model.js';
import { ITextResourcePropertiesService } from './textResourceConfiguration.js';

function MODEL_ID(resource: URI): string {
	consoleObservableLogger.debug(`>>> Entering MODEL_ID(resource=${resource})`);
	consoleObservableLogger.debug(`<<< Exiting MODEL_ID(resource=${resource})`);
	return resource.toString();
}

class ModelData implements IDisposable {

	private readonly _modelEventListeners = new DisposableStore();

	constructor(
		public readonly model: TextModel,
		onWillDispose: (model: ITextModel) => void,
		onDidChangeLanguage: (model: ITextModel, e: IModelLanguageChangedEvent) => void
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(model=${model},onWillDispose=${onWillDispose},onDidChangeLanguage=${onDidChangeLanguage})`);
		this.model = model;
		this._modelEventListeners.add(model.onWillDispose(() => onWillDispose(model)));
		this._modelEventListeners.add(model.onDidChangeLanguage((e) => onDidChangeLanguage(model, e)));
		consoleObservableLogger.debug(`constructor(model=${model},onWillDispose=${onWillDispose},onDidChangeLanguage=${onDidChangeLanguage}): this.model → ${this.model}`);
	}

	public dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._modelEventListeners.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}

interface IRawEditorConfig {
	tabSize?: unknown;
	indentSize?: unknown;
	insertSpaces?: unknown;
	detectIndentation?: unknown;
	trimAutoWhitespace?: unknown;
	creationOptions?: unknown;
	largeFileOptimizations?: unknown;
	bracketPairColorization?: unknown;
}

interface IRawConfig {
	eol?: unknown;
	editor?: IRawEditorConfig;
}

const DEFAULT_EOL = (platform.isLinux || platform.isMacintosh) ? DefaultEndOfLine.LF : DefaultEndOfLine.CRLF;

class DisposedModelInfo {
	constructor(
		public readonly uri: URI,
		public readonly initialUndoRedoSnapshot: ResourceEditStackSnapshot | null,
		public readonly time: number,
		public readonly sharesUndoRedoStack: boolean,
		public readonly heapSize: number,
		public readonly sha1: string,
		public readonly versionId: number,
		public readonly alternativeVersionId: number,
	) { }
}

export class ModelService extends Disposable implements IModelService {

	public static MAX_MEMORY_FOR_CLOSED_FILES_UNDO_STACK = 20 * 1024 * 1024;

	public _serviceBrand: undefined;

	private readonly _onModelAdded: Emitter<ITextModel> = this._register(new Emitter<ITextModel>());
	public readonly onModelAdded: Event<ITextModel> = this._onModelAdded.event;

	private readonly _onModelRemoved: Emitter<ITextModel> = this._register(new Emitter<ITextModel>());
	public readonly onModelRemoved: Event<ITextModel> = this._onModelRemoved.event;

	private readonly _onModelModeChanged = this._register(new Emitter<{ model: ITextModel; oldLanguageId: string }>());
	public readonly onModelLanguageChanged = this._onModelModeChanged.event;

	private _modelCreationOptionsByLanguageAndResource: { [languageAndResource: string]: ITextModelCreationOptions };

	/**
	 * All the models known in the system.
	 */
	private readonly _models: { [modelId: string]: ModelData };
	private readonly _disposedModels: Map<string, DisposedModelInfo>;
	private _disposedModelsHeapSize: number;

	constructor(
		@IConfigurationService private readonly _configurationService: IConfigurationService,
		@ITextResourcePropertiesService private readonly _resourcePropertiesService: ITextResourcePropertiesService,
		@IUndoRedoService private readonly _undoRedoService: IUndoRedoService,
		@IInstantiationService private readonly _instantiationService: IInstantiationService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_configurationService=${_configurationService},_resourcePropertiesService=${_resourcePropertiesService},_undoRedoService=${_undoRedoService},_instantiationService=${_instantiationService})`);
		this._modelCreationOptionsByLanguageAndResource = Object.create(null);
		this._models = {};
		this._disposedModels = new Map<string, DisposedModelInfo>();
		this._disposedModelsHeapSize = 0;

		consoleObservableLogger.debug(`constructor(_configurationService=${_configurationService},_resourcePropertiesService=${_resourcePropertiesService},_undoRedoService=${_undoRedoService},_instantiationService=${_instantiationService}): this._models → ${this._models}`);
		this._register(this._configurationService.onDidChangeConfiguration(e => this._updateModelOptions(e)));
		this._updateModelOptions(undefined);
	}

	private static _readModelOptions(config: IRawConfig, isForSimpleWidget: boolean): ITextModelCreationOptions {
		let tabSize = EDITOR_MODEL_DEFAULTS.tabSize;
		consoleObservableLogger.debug(`_readModelOptions(config=${config},isForSimpleWidget=${isForSimpleWidget}): tabSize → ${tabSize}`);
		if (config.editor && typeof config.editor.tabSize !== 'undefined') {
			consoleObservableLogger.debug(`>>> Entering _readModelOptions(config=${config},isForSimpleWidget=${isForSimpleWidget})`);
			consoleObservableLogger.debug(`<<< Exiting _readModelOptions(config=${config},isForSimpleWidget=${isForSimpleWidget})`);
			tabSize = clampedInt(config.editor.tabSize, EDITOR_MODEL_DEFAULTS.tabSize, 1, 100);
		}

		let indentSize: number | 'tabSize' = 'tabSize';
		if (config.editor && typeof config.editor.indentSize !== 'undefined' && config.editor.indentSize !== 'tabSize') {
			indentSize = clampedInt(config.editor.indentSize, 'tabSize', 1, 100);
		}

		let insertSpaces = EDITOR_MODEL_DEFAULTS.insertSpaces;
		consoleObservableLogger.debug(`_readModelOptions(config=${config},isForSimpleWidget=${isForSimpleWidget}): insertSpaces → ${insertSpaces}`);
		if (config.editor && typeof config.editor.insertSpaces !== 'undefined') {
			insertSpaces = (config.editor.insertSpaces === 'false' ? false : Boolean(config.editor.insertSpaces));
		}

		let newDefaultEOL = DEFAULT_EOL;
		consoleObservableLogger.debug(`_readModelOptions(config=${config},isForSimpleWidget=${isForSimpleWidget}): newDefaultEOL → ${newDefaultEOL}`);
		const eol = config.eol;
		if (eol === '\r\n') {
			newDefaultEOL = DefaultEndOfLine.CRLF;
		} else if (eol === '\n') {
			newDefaultEOL = DefaultEndOfLine.LF;
		}

		let trimAutoWhitespace = EDITOR_MODEL_DEFAULTS.trimAutoWhitespace;
		consoleObservableLogger.debug(`_readModelOptions(config=${config},isForSimpleWidget=${isForSimpleWidget}): trimAutoWhitespace → ${trimAutoWhitespace}`);
		if (config.editor && typeof config.editor.trimAutoWhitespace !== 'undefined') {
			trimAutoWhitespace = (config.editor.trimAutoWhitespace === 'false' ? false : Boolean(config.editor.trimAutoWhitespace));
		}

		let detectIndentation = EDITOR_MODEL_DEFAULTS.detectIndentation;
		consoleObservableLogger.debug(`_readModelOptions(config=${config},isForSimpleWidget=${isForSimpleWidget}): detectIndentation → ${detectIndentation}`);
		if (config.editor && typeof config.editor.detectIndentation !== 'undefined') {
			detectIndentation = (config.editor.detectIndentation === 'false' ? false : Boolean(config.editor.detectIndentation));
		}

		let largeFileOptimizations = EDITOR_MODEL_DEFAULTS.largeFileOptimizations;
		consoleObservableLogger.debug(`_readModelOptions(config=${config},isForSimpleWidget=${isForSimpleWidget}): largeFileOptimizations → ${largeFileOptimizations}`);
		if (config.editor && typeof config.editor.largeFileOptimizations !== 'undefined') {
			largeFileOptimizations = (config.editor.largeFileOptimizations === 'false' ? false : Boolean(config.editor.largeFileOptimizations));
		}
		let bracketPairColorizationOptions = EDITOR_MODEL_DEFAULTS.bracketPairColorizationOptions;
		if (config.editor?.bracketPairColorization && typeof config.editor.bracketPairColorization === 'object') {
			const bpConfig = config.editor.bracketPairColorization as { enabled?: unknown; independentColorPoolPerBracketType?: unknown };
			bracketPairColorizationOptions = {
				enabled: !!bpConfig.enabled,
				independentColorPoolPerBracketType: !!bpConfig.independentColorPoolPerBracketType
			};
		}

		return {
			isForSimpleWidget: isForSimpleWidget,
			tabSize: tabSize,
			indentSize: indentSize,
			insertSpaces: insertSpaces,
			detectIndentation: detectIndentation,
			defaultEOL: newDefaultEOL,
			trimAutoWhitespace: trimAutoWhitespace,
			largeFileOptimizations: largeFileOptimizations,
			bracketPairColorizationOptions
		};
	}

	private _getEOL(resource: URI | undefined, language: string): string {
		if (resource) {
			consoleObservableLogger.debug(`>>> Entering _getEOL(resource=${resource},language=${language})`);
			consoleObservableLogger.debug(`<<< Exiting _getEOL(resource=${resource},language=${language})`);
			return this._resourcePropertiesService.getEOL(resource, language);
		}
		const eol = this._configurationService.getValue('files.eol', { overrideIdentifier: language });
		consoleObservableLogger.debug(`_getEOL(resource=${resource},language=${language}): eol → ${eol}`);
		if (eol && typeof eol === 'string' && eol !== 'auto') {
			return eol;
		}
		return platform.OS === platform.OperatingSystem.Linux || platform.OS === platform.OperatingSystem.Macintosh ? '\n' : '\r\n';
	}

	private _shouldRestoreUndoStack(): boolean {
		const result = this._configurationService.getValue('files.restoreUndoStack');
		consoleObservableLogger.debug(`_shouldRestoreUndoStack(): result → ${result}`);
		consoleObservableLogger.debug('>>> Entering _shouldRestoreUndoStack()');
		if (typeof result === 'boolean') {
		consoleObservableLogger.debug('<<< Exiting _shouldRestoreUndoStack()');
			return result;
		}
		return true;
	}

	public getCreationOptions(languageIdOrSelection: string | ILanguageSelection, resource: URI | undefined, isForSimpleWidget: boolean): ITextModelCreationOptions {
		const language = (typeof languageIdOrSelection === 'string' ? languageIdOrSelection : languageIdOrSelection.languageId);
		consoleObservableLogger.debug(`getCreationOptions(languageIdOrSelection=${languageIdOrSelection},resource=${resource},isForSimpleWidget=${isForSimpleWidget}): language → ${language}`);
		let creationOptions = this._modelCreationOptionsByLanguageAndResource[language + resource];
		if (!creationOptions) {
			consoleObservableLogger.debug(`>>> Entering getCreationOptions(languageIdOrSelection=${languageIdOrSelection},resource=${resource},isForSimpleWidget=${isForSimpleWidget})`);
			const editor = this._configurationService.getValue<IRawEditorConfig>('editor', { overrideIdentifier: language, resource });
			const eol = this._getEOL(resource, language);
			consoleObservableLogger.debug(`getCreationOptions(languageIdOrSelection=${languageIdOrSelection},resource=${resource},isForSimpleWidget=${isForSimpleWidget}): editor → ${editor}`);
			consoleObservableLogger.debug(`getCreationOptions(languageIdOrSelection=${languageIdOrSelection},resource=${resource},isForSimpleWidget=${isForSimpleWidget}): eol → ${eol}`);
			creationOptions = ModelService._readModelOptions({ editor, eol }, isForSimpleWidget);
			this._modelCreationOptionsByLanguageAndResource[language + resource] = creationOptions;
			consoleObservableLogger.debug(`getCreationOptions(languageIdOrSelection=${languageIdOrSelection},resource=${resource},isForSimpleWidget=${isForSimpleWidget}): creationOptions → ${creationOptions}`);
		}
		return creationOptions;
	}

	private _updateModelOptions(e: IConfigurationChangeEvent | undefined): void {
		const oldOptionsByLanguageAndResource = this._modelCreationOptionsByLanguageAndResource;
		this._modelCreationOptionsByLanguageAndResource = Object.create(null);

		// Update options on all models
		const keys = Object.keys(this._models);
		consoleObservableLogger.debug(`_updateModelOptions(e=${e}): keys → ${keys}`);
		for (let i = 0, len = keys.length; i < len; i++) {
			consoleObservableLogger.debug(`>>> Entering _updateModelOptions(e=${e})`);
			const modelId = keys[i];
			const modelData = this._models[modelId];
			const language = modelData.model.getLanguageId();
			consoleObservableLogger.debug(`_updateModelOptions(e=${e}): language → ${language}`);
			const uri = modelData.model.uri;

			if (e && !e.affectsConfiguration('editor', { overrideIdentifier: language, resource: uri }) && !e.affectsConfiguration('files.eol', { overrideIdentifier: language, resource: uri })) {
				continue; // perf: skip if this model is not affected by configuration change
			}

			const oldOptions = oldOptionsByLanguageAndResource[language + uri];
			const newOptions = this.getCreationOptions(language, uri, modelData.model.isForSimpleWidget);
			ModelService._setModelOptionsForModel(modelData.model, newOptions, oldOptions);
			consoleObservableLogger.debug(`_updateModelOptions(e=${e}): newOptions → ${newOptions}`);
		}
	}

	private static _setModelOptionsForModel(model: ITextModel, newOptions: ITextModelCreationOptions, currentOptions: ITextModelCreationOptions): void {
		if (currentOptions && currentOptions.defaultEOL !== newOptions.defaultEOL && model.getLineCount() === 1) {
			consoleObservableLogger.debug(`>>> Entering _setModelOptionsForModel(model=${model},newOptions=${newOptions},currentOptions=${currentOptions})`);
			consoleObservableLogger.debug(`<<< Exiting _setModelOptionsForModel(model=${model},newOptions=${newOptions},currentOptions=${currentOptions})`);
			model.setEOL(newOptions.defaultEOL === DefaultEndOfLine.LF ? EndOfLineSequence.LF : EndOfLineSequence.CRLF);
		}

		if (currentOptions
			&& (currentOptions.detectIndentation === newOptions.detectIndentation)
			&& (currentOptions.insertSpaces === newOptions.insertSpaces)
			&& (currentOptions.tabSize === newOptions.tabSize)
			&& (currentOptions.indentSize === newOptions.indentSize)
			&& (currentOptions.trimAutoWhitespace === newOptions.trimAutoWhitespace)
			&& equals(currentOptions.bracketPairColorizationOptions, newOptions.bracketPairColorizationOptions)
		) {
			// Same indent opts, no need to touch the model
			return;
		}

		if (newOptions.detectIndentation) {
			model.detectIndentation(newOptions.insertSpaces, newOptions.tabSize);
			model.updateOptions({
				trimAutoWhitespace: newOptions.trimAutoWhitespace,
				bracketColorizationOptions: newOptions.bracketPairColorizationOptions
			});
		} else {
			model.updateOptions({
				insertSpaces: newOptions.insertSpaces,
				tabSize: newOptions.tabSize,
				indentSize: newOptions.indentSize,
				trimAutoWhitespace: newOptions.trimAutoWhitespace,
				bracketColorizationOptions: newOptions.bracketPairColorizationOptions
			});
		}
	}

	// --- begin IModelService

	private _insertDisposedModel(disposedModelData: DisposedModelInfo): void {
		consoleObservableLogger.debug(`>>> Entering _insertDisposedModel(disposedModelData=${disposedModelData})`);
		this._disposedModels.set(MODEL_ID(disposedModelData.uri), disposedModelData);
		this._disposedModelsHeapSize += disposedModelData.heapSize;
		consoleObservableLogger.debug(`<<< Exiting _insertDisposedModel(disposedModelData=${disposedModelData})`);
	}

	private _removeDisposedModel(resource: URI): DisposedModelInfo | undefined {
		const disposedModelData = this._disposedModels.get(MODEL_ID(resource));
		if (disposedModelData) {
			consoleObservableLogger.debug(`>>> Entering _removeDisposedModel(resource=${resource})`);
			consoleObservableLogger.debug(`<<< Exiting _removeDisposedModel(resource=${resource})`);
			this._disposedModelsHeapSize -= disposedModelData.heapSize;
		}
		this._disposedModels.delete(MODEL_ID(resource));
		return disposedModelData;
	}

	private _ensureDisposedModelsHeapSize(maxModelsHeapSize: number): void {
		if (this._disposedModelsHeapSize > maxModelsHeapSize) {
			consoleObservableLogger.debug(`>>> Entering _ensureDisposedModelsHeapSize(maxModelsHeapSize=${maxModelsHeapSize})`);
			// we must remove some old undo stack elements to free up some memory
			const disposedModels: DisposedModelInfo[] = [];
			this._disposedModels.forEach(entry => {
				if (!entry.sharesUndoRedoStack) {
					disposedModels.push(entry);
				}
			});
			disposedModels.sort((a, b) => a.time - b.time);
			while (disposedModels.length > 0 && this._disposedModelsHeapSize > maxModelsHeapSize) {
				const disposedModel = disposedModels.shift()!;
				consoleObservableLogger.debug(`_ensureDisposedModelsHeapSize(maxModelsHeapSize=${maxModelsHeapSize}): disposedModel → ${disposedModel}`);
				this._removeDisposedModel(disposedModel.uri);
				if (disposedModel.initialUndoRedoSnapshot !== null) {
					this._undoRedoService.restoreSnapshot(disposedModel.initialUndoRedoSnapshot);
					consoleObservableLogger.debug(`<<< Exiting _ensureDisposedModelsHeapSize(maxModelsHeapSize=${maxModelsHeapSize})`);
				}
			}
		}
	}

	private _createModelData(value: string | ITextBufferFactory, languageIdOrSelection: string | ILanguageSelection, resource: URI | undefined, isForSimpleWidget: boolean): ModelData {
		// create & save the model
		const options = this.getCreationOptions(languageIdOrSelection, resource, isForSimpleWidget);
		consoleObservableLogger.debug(`_createModelData(value=${value},languageIdOrSelection=${languageIdOrSelection},resource=${resource},isForSimpleWidget=${isForSimpleWidget}): options → ${options}`);
		const model: TextModel = this._instantiationService.createInstance(TextModel,
			value,
			languageIdOrSelection,
			options,
			resource
		);
		if (resource && this._disposedModels.has(MODEL_ID(resource))) {
			consoleObservableLogger.debug(`>>> Entering _createModelData(value=${value},languageIdOrSelection=${languageIdOrSelection},resource=${resource},isForSimpleWidget=${isForSimpleWidget})`);
			const disposedModelData = this._removeDisposedModel(resource)!;
			const elements = this._undoRedoService.getElements(resource);
			consoleObservableLogger.debug(`_createModelData(value=${value},languageIdOrSelection=${languageIdOrSelection},resource=${resource},isForSimpleWidget=${isForSimpleWidget}): disposedModelData → ${disposedModelData}`);
			const sha1Computer = this._getSHA1Computer();
			const sha1IsEqual = (
				sha1Computer.canComputeSHA1(model)
					? sha1Computer.computeSHA1(model) === disposedModelData.sha1
					: false
			);
			if (sha1IsEqual || disposedModelData.sharesUndoRedoStack) {
				consoleObservableLogger.debug(`_createModelData(value=${value},languageIdOrSelection=${languageIdOrSelection},resource=${resource},isForSimpleWidget=${isForSimpleWidget}): elements → ${elements}`);
				consoleObservableLogger.debug(`_createModelData(value=${value},languageIdOrSelection=${languageIdOrSelection},resource=${resource},isForSimpleWidget=${isForSimpleWidget}): sha1Computer → ${sha1Computer}`);
				for (const element of elements.past) {
					if (isEditStackElement(element) && element.matchesResource(resource)) {
						element.setModel(model);
					}
				}
				for (const element of elements.future) {
					if (isEditStackElement(element) && element.matchesResource(resource)) {
						element.setModel(model);
					}
				}
				this._undoRedoService.setElementsValidFlag(resource, true, (element) => (isEditStackElement(element) && element.matchesResource(resource)));
				if (sha1IsEqual) {
					model._overwriteVersionId(disposedModelData.versionId);
					model._overwriteAlternativeVersionId(disposedModelData.alternativeVersionId);
					model._overwriteInitialUndoRedoSnapshot(disposedModelData.initialUndoRedoSnapshot);
				}
			} else {
				if (disposedModelData.initialUndoRedoSnapshot !== null) {
					this._undoRedoService.restoreSnapshot(disposedModelData.initialUndoRedoSnapshot);
				}
			consoleObservableLogger.debug(`<<< Exiting _createModelData(value=${value},languageIdOrSelection=${languageIdOrSelection},resource=${resource},isForSimpleWidget=${isForSimpleWidget})`);
			}
		}
		const modelId = MODEL_ID(model.uri);
		consoleObservableLogger.debug(`_createModelData(value=${value},languageIdOrSelection=${languageIdOrSelection},resource=${resource},isForSimpleWidget=${isForSimpleWidget}): modelId → ${modelId}`);

		if (this._models[modelId]) {
			// There already exists a model with this id => this is a programmer error
			throw new Error('ModelService: Cannot add model because it already exists!');
		}

		const modelData = new ModelData(
			model,
			(model) => this._onWillDispose(model),
			(model, e) => this._onDidChangeLanguage(model, e)
		);
		this._models[modelId] = modelData;
		consoleObservableLogger.debug(`_createModelData(value=${value},languageIdOrSelection=${languageIdOrSelection},resource=${resource},isForSimpleWidget=${isForSimpleWidget}): modelData → ${modelData}`);

		return modelData;
	}

	public updateModel(model: ITextModel, value: string | ITextBufferFactory, reason: TextModelEditSource = EditSources.unknown({ name: 'updateModel' })): void {
		const options = this.getCreationOptions(model.getLanguageId(), model.uri, model.isForSimpleWidget);
		consoleObservableLogger.debug(`updateModel(model=${model},value=${value},reason=${reason}): options → ${options}`);
		const { textBuffer, disposable } = createTextBuffer(value, options.defaultEOL);

		// Return early if the text is already set in that form
		if (model.equalsTextBuffer(textBuffer)) {
			consoleObservableLogger.debug(`>>> Entering updateModel(model=${model},value=${value},reason=${reason})`);
			disposable.dispose();
			consoleObservableLogger.debug(`<<< Exiting updateModel(model=${model},value=${value},reason=${reason})`);
			return;
		}

		// Otherwise find a diff between the values and update model
		model.pushStackElement();
		model.pushEOL(textBuffer.getEOL() === '\r\n' ? EndOfLineSequence.CRLF : EndOfLineSequence.LF);
		model.pushEditOperations(
			[],
			ModelService._computeEdits(model, textBuffer),
			() => [],
			undefined,
			reason
		);
		model.pushStackElement();
		disposable.dispose();
	}

	private static _commonPrefix(a: ITextModel, aLen: number, aDelta: number, b: ITextBuffer, bLen: number, bDelta: number): number {
		const maxResult = Math.min(aLen, bLen);
		consoleObservableLogger.debug(`_commonPrefix(a=${a},aLen=${aLen},aDelta=${aDelta},b=${b},bLen=${bLen},bDelta=${bDelta}): maxResult → ${maxResult}`);

		let result = 0;
		consoleObservableLogger.debug(`_commonPrefix(a=${a},aLen=${aLen},aDelta=${aDelta},b=${b},bLen=${bLen},bDelta=${bDelta}): result → ${result}`);
		for (let i = 0; i < maxResult && a.getLineContent(aDelta + i) === b.getLineContent(bDelta + i); i++) {
			consoleObservableLogger.debug(`>>> Entering _commonPrefix(a=${a},aLen=${aLen},aDelta=${aDelta},b=${b},bLen=${bLen},bDelta=${bDelta})`);
			consoleObservableLogger.debug(`<<< Exiting _commonPrefix(a=${a},aLen=${aLen},aDelta=${aDelta},b=${b},bLen=${bLen},bDelta=${bDelta})`);
			result++;
		}
		return result;
	}

	private static _commonSuffix(a: ITextModel, aLen: number, aDelta: number, b: ITextBuffer, bLen: number, bDelta: number): number {
		const maxResult = Math.min(aLen, bLen);
		consoleObservableLogger.debug(`_commonSuffix(a=${a},aLen=${aLen},aDelta=${aDelta},b=${b},bLen=${bLen},bDelta=${bDelta}): maxResult → ${maxResult}`);

		let result = 0;
		consoleObservableLogger.debug(`_commonSuffix(a=${a},aLen=${aLen},aDelta=${aDelta},b=${b},bLen=${bLen},bDelta=${bDelta}): result → ${result}`);
		for (let i = 0; i < maxResult && a.getLineContent(aDelta + aLen - i) === b.getLineContent(bDelta + bLen - i); i++) {
			consoleObservableLogger.debug(`>>> Entering _commonSuffix(a=${a},aLen=${aLen},aDelta=${aDelta},b=${b},bLen=${bLen},bDelta=${bDelta})`);
			consoleObservableLogger.debug(`<<< Exiting _commonSuffix(a=${a},aLen=${aLen},aDelta=${aDelta},b=${b},bLen=${bLen},bDelta=${bDelta})`);
			result++;
		}
		return result;
	}

	/**
	 * Compute edits to bring `model` to the state of `textSource`.
	 */
	public static _computeEdits(model: ITextModel, textBuffer: ITextBuffer): ISingleEditOperation[] {
		const modelLineCount = model.getLineCount();
		consoleObservableLogger.debug(`_computeEdits(model=${model},textBuffer=${textBuffer}): modelLineCount → ${modelLineCount}`);
		const textBufferLineCount = textBuffer.getLineCount();
		consoleObservableLogger.debug(`_computeEdits(model=${model},textBuffer=${textBuffer}): textBufferLineCount → ${textBufferLineCount}`);
		const commonPrefix = this._commonPrefix(model, modelLineCount, 1, textBuffer, textBufferLineCount, 1);
		consoleObservableLogger.debug(`_computeEdits(model=${model},textBuffer=${textBuffer}): commonPrefix → ${commonPrefix}`);

		if (modelLineCount === textBufferLineCount && commonPrefix === modelLineCount) {
			consoleObservableLogger.debug(`>>> Entering _computeEdits(model=${model},textBuffer=${textBuffer})`);
			// equality case
			consoleObservableLogger.debug(`<<< Exiting _computeEdits(model=${model},textBuffer=${textBuffer})`);
			return [];
		}

		const commonSuffix = this._commonSuffix(model, modelLineCount - commonPrefix, commonPrefix, textBuffer, textBufferLineCount - commonPrefix, commonPrefix);
		consoleObservableLogger.debug(`_computeEdits(model=${model},textBuffer=${textBuffer}): commonSuffix → ${commonSuffix}`);

		let oldRange: Range;
		let newRange: Range;
		if (commonSuffix > 0) {
			oldRange = new Range(commonPrefix + 1, 1, modelLineCount - commonSuffix + 1, 1);
			newRange = new Range(commonPrefix + 1, 1, textBufferLineCount - commonSuffix + 1, 1);
		} else if (commonPrefix > 0) {
			oldRange = new Range(commonPrefix, model.getLineMaxColumn(commonPrefix), modelLineCount, model.getLineMaxColumn(modelLineCount));
			newRange = new Range(commonPrefix, 1 + textBuffer.getLineLength(commonPrefix), textBufferLineCount, 1 + textBuffer.getLineLength(textBufferLineCount));
		} else {
			oldRange = new Range(1, 1, modelLineCount, model.getLineMaxColumn(modelLineCount));
			newRange = new Range(1, 1, textBufferLineCount, 1 + textBuffer.getLineLength(textBufferLineCount));
		}

		return [EditOperation.replaceMove(oldRange, textBuffer.getValueInRange(newRange, EndOfLinePreference.TextDefined))];
	}

	public createModel(value: string | ITextBufferFactory, languageSelection: ILanguageSelection | null, resource?: URI, isForSimpleWidget: boolean = false): ITextModel {
		let modelData: ModelData;

		if (languageSelection) {
			consoleObservableLogger.debug(`>>> Entering createModel(value=${value},languageSelection=${languageSelection},resource=${resource},isForSimpleWidget=${isForSimpleWidget})`);
			consoleObservableLogger.debug(`<<< Exiting createModel(value=${value},languageSelection=${languageSelection},resource=${resource},isForSimpleWidget=${isForSimpleWidget})`);
			modelData = this._createModelData(value, languageSelection, resource, isForSimpleWidget);
		} else {
			modelData = this._createModelData(value, PLAINTEXT_LANGUAGE_ID, resource, isForSimpleWidget);
		}

		this._onModelAdded.fire(modelData.model);

		return modelData.model;
	}

	public destroyModel(resource: URI): void {
		// We need to support that not all models get disposed through this service (i.e. model.dispose() should work!)
		const modelData = this._models[MODEL_ID(resource)];
		if (!modelData) {
			consoleObservableLogger.debug(`>>> Entering destroyModel(resource=${resource})`);
			return;
		}
		modelData.model.dispose();
	}

	public getModels(): ITextModel[] {
		const ret: ITextModel[] = [];

		const keys = Object.keys(this._models);
		consoleObservableLogger.debug(`getModels(): keys → ${keys}`);
		consoleObservableLogger.debug('>>> Entering getModels()');
		for (let i = 0, len = keys.length; i < len; i++) {
			const modelId = keys[i];
			ret.push(this._models[modelId].model);
		}

		consoleObservableLogger.debug('<<< Exiting getModels()');
		return ret;
	}

	public getModel(resource: URI): ITextModel | null {
		const modelId = MODEL_ID(resource);
		consoleObservableLogger.debug(`getModel(resource=${resource}): modelId → ${modelId}`);
		const modelData = this._models[modelId];
		if (!modelData) {
			consoleObservableLogger.debug(`>>> Entering getModel(resource=${resource})`);
		consoleObservableLogger.debug(`<<< Exiting getModel(resource=${resource})`);
			return null;
		}
		return modelData.model;
	}

	// --- end IModelService

	protected _schemaShouldMaintainUndoRedoElements(resource: URI) {
		consoleObservableLogger.debug(`>>> Entering _schemaShouldMaintainUndoRedoElements(resource=${resource})`);
		consoleObservableLogger.debug(`<<< Exiting _schemaShouldMaintainUndoRedoElements(resource=${resource})`);
		return (
			resource.scheme === Schemas.file
			|| resource.scheme === Schemas.vscodeRemote
			|| resource.scheme === Schemas.vscodeUserData
			|| resource.scheme === Schemas.vscodeNotebookCell
			|| resource.scheme === 'fake-fs' // for tests
		);
	}

	private _onWillDispose(model: ITextModel): void {
		const modelId = MODEL_ID(model.uri);
		consoleObservableLogger.debug(`_onWillDispose(model=${model}): modelId → ${modelId}`);
		const modelData = this._models[modelId];

		const sharesUndoRedoStack = (this._undoRedoService.getUriComparisonKey(model.uri) !== model.uri.toString());
		consoleObservableLogger.debug(`_onWillDispose(model=${model}): sharesUndoRedoStack → ${sharesUndoRedoStack}`);
		let maintainUndoRedoStack = false;
		consoleObservableLogger.debug(`_onWillDispose(model=${model}): maintainUndoRedoStack → ${maintainUndoRedoStack}`);
		let heapSize = 0;
		if (sharesUndoRedoStack || (this._shouldRestoreUndoStack() && this._schemaShouldMaintainUndoRedoElements(model.uri))) {
			consoleObservableLogger.debug(`>>> Entering _onWillDispose(model=${model})`);
			const elements = this._undoRedoService.getElements(model.uri);
			if (elements.past.length > 0 || elements.future.length > 0) {
				consoleObservableLogger.debug(`_onWillDispose(model=${model}): elements → ${elements}`);
				for (const element of elements.past) {
					if (isEditStackElement(element) && element.matchesResource(model.uri)) {
						maintainUndoRedoStack = true;
						heapSize += element.heapSize(model.uri);
						element.setModel(model.uri); // remove reference from text buffer instance
					}
				}
				for (const element of elements.future) {
					if (isEditStackElement(element) && element.matchesResource(model.uri)) {
						maintainUndoRedoStack = true;
						heapSize += element.heapSize(model.uri);
						element.setModel(model.uri); // remove reference from text buffer instance
					}
				}
			consoleObservableLogger.debug(`<<< Exiting _onWillDispose(model=${model})`);
			}
		}

		const maxMemory = ModelService.MAX_MEMORY_FOR_CLOSED_FILES_UNDO_STACK;
		consoleObservableLogger.debug(`_onWillDispose(model=${model}): maxMemory → ${maxMemory}`);
		const sha1Computer = this._getSHA1Computer();
		consoleObservableLogger.debug(`_onWillDispose(model=${model}): sha1Computer → ${sha1Computer}`);
		if (!maintainUndoRedoStack) {
			if (!sharesUndoRedoStack) {
				const initialUndoRedoSnapshot = modelData.model.getInitialUndoRedoSnapshot();
				if (initialUndoRedoSnapshot !== null) {
					this._undoRedoService.restoreSnapshot(initialUndoRedoSnapshot);
				}
			}
		} else if (!sharesUndoRedoStack && (heapSize > maxMemory || !sha1Computer.canComputeSHA1(model))) {
			// the undo stack for this file would never fit in the configured memory or the file is very large, so don't bother with it.
			const initialUndoRedoSnapshot = modelData.model.getInitialUndoRedoSnapshot();
			consoleObservableLogger.debug(`_onWillDispose(model=${model}): initialUndoRedoSnapshot → ${initialUndoRedoSnapshot}`);
			if (initialUndoRedoSnapshot !== null) {
				this._undoRedoService.restoreSnapshot(initialUndoRedoSnapshot);
			}
		} else {
			this._ensureDisposedModelsHeapSize(maxMemory - heapSize);
			// We only invalidate the elements, but they remain in the undo-redo service.
			this._undoRedoService.setElementsValidFlag(model.uri, false, (element) => (isEditStackElement(element) && element.matchesResource(model.uri)));
			this._insertDisposedModel(new DisposedModelInfo(model.uri, modelData.model.getInitialUndoRedoSnapshot(), Date.now(), sharesUndoRedoStack, heapSize, sha1Computer.computeSHA1(model), model.getVersionId(), model.getAlternativeVersionId()));
		}

		delete this._models[modelId];
		modelData.dispose();

		// clean up cache
		delete this._modelCreationOptionsByLanguageAndResource[model.getLanguageId() + model.uri];

		this._onModelRemoved.fire(model);
	}

	private _onDidChangeLanguage(model: ITextModel, e: IModelLanguageChangedEvent): void {
		consoleObservableLogger.debug(`>>> Entering _onDidChangeLanguage(model=${model},e=${e})`);
		const oldLanguageId = e.oldLanguage;
		const newLanguageId = model.getLanguageId();
		consoleObservableLogger.debug(`_onDidChangeLanguage(model=${model},e=${e}): newLanguageId → ${newLanguageId}`);
		const oldOptions = this.getCreationOptions(oldLanguageId, model.uri, model.isForSimpleWidget);
		consoleObservableLogger.debug(`_onDidChangeLanguage(model=${model},e=${e}): oldOptions → ${oldOptions}`);
		const newOptions = this.getCreationOptions(newLanguageId, model.uri, model.isForSimpleWidget);
		consoleObservableLogger.debug(`_onDidChangeLanguage(model=${model},e=${e}): newOptions → ${newOptions}`);
		ModelService._setModelOptionsForModel(model, newOptions, oldOptions);
		this._onModelModeChanged.fire({ model, oldLanguageId: oldLanguageId });
		consoleObservableLogger.debug(`<<< Exiting _onDidChangeLanguage(model=${model},e=${e})`);
	}

	protected _getSHA1Computer(): ITextModelSHA1Computer {
		consoleObservableLogger.debug('>>> Entering _getSHA1Computer()');
		consoleObservableLogger.debug('<<< Exiting _getSHA1Computer()');
		return new DefaultModelSHA1Computer();
	}
}

export interface ITextModelSHA1Computer {
	canComputeSHA1(model: ITextModel): boolean;
	computeSHA1(model: ITextModel): string;
}

export class DefaultModelSHA1Computer implements ITextModelSHA1Computer {

	public static MAX_MODEL_SIZE = 10 * 1024 * 1024; // takes 200ms to compute a sha1 on a 10MB model on a new machine

	canComputeSHA1(model: ITextModel): boolean {
		consoleObservableLogger.debug(`>>> Entering canComputeSHA1(model=${model})`);
		consoleObservableLogger.debug(`<<< Exiting canComputeSHA1(model=${model})`);
		return (model.getValueLength() <= DefaultModelSHA1Computer.MAX_MODEL_SIZE);
	}

	computeSHA1(model: ITextModel): string {
		// compute the sha1
		const shaComputer = new StringSHA1();
		consoleObservableLogger.debug(`computeSHA1(model=${model}): shaComputer → ${shaComputer}`);
		const snapshot = model.createSnapshot();
		consoleObservableLogger.debug(`computeSHA1(model=${model}): snapshot → ${snapshot}`);
		let text: string | null;
		while ((text = snapshot.read())) {
			consoleObservableLogger.debug(`>>> Entering computeSHA1(model=${model})`);
			consoleObservableLogger.debug(`<<< Exiting computeSHA1(model=${model})`);
			shaComputer.update(text);
		}
		return shaComputer.digest();
	}
}
