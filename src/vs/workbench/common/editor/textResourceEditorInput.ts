consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DEFAULT_EDITOR_ASSOCIATION, GroupIdentifier, IRevertOptions, isResourceEditorInput, IUntypedEditorInput } from '../editor.js';
import { EditorInput } from './editorInput.js';
import { AbstractResourceEditorInput } from './resourceEditorInput.js';
import { URI } from '../../../base/common/uri.js';
import { ITextFileService, ITextFileSaveOptions, ILanguageSupport } from '../../services/textfile/common/textfiles.js';
import { IEditorService } from '../../services/editor/common/editorService.js';
import { IFileService } from '../../../platform/files/common/files.js';
import { ILabelService } from '../../../platform/label/common/label.js';
import { Schemas } from '../../../base/common/network.js';
import { isEqual } from '../../../base/common/resources.js';
import { ITextEditorModel, ITextModelService } from '../../../editor/common/services/resolverService.js';
import { TextResourceEditorModel } from './textResourceEditorModel.js';
import { IReference } from '../../../base/common/lifecycle.js';
import { createTextBufferFactory } from '../../../editor/common/model/textModel.js';
import { IFilesConfigurationService } from '../../services/filesConfiguration/common/filesConfigurationService.js';
import { ITextResourceConfigurationService } from '../../../editor/common/services/textResourceConfiguration.js';
import { ICustomEditorLabelService } from '../../services/editor/common/customEditorLabelService.js';

/**
 * The base class for all editor inputs that open in text editors.
 */
export abstract class AbstractTextResourceEditorInput extends AbstractResourceEditorInput {

	constructor(
		resource: URI,
		preferredResource: URI | undefined,
		@IEditorService protected readonly editorService: IEditorService,
		@ITextFileService protected readonly textFileService: ITextFileService,
		@ILabelService labelService: ILabelService,
		@IFileService fileService: IFileService,
		@IFilesConfigurationService filesConfigurationService: IFilesConfigurationService,
		@ITextResourceConfigurationService textResourceConfigurationService: ITextResourceConfigurationService,
		@ICustomEditorLabelService customEditorLabelService: ICustomEditorLabelService
	) {
		super(resource, preferredResource, labelService, fileService, filesConfigurationService, textResourceConfigurationService, customEditorLabelService);
	}

	override save(group: GroupIdentifier, options?: ITextFileSaveOptions): Promise<IUntypedEditorInput | undefined> {

		// If this is neither an `untitled` resource, nor a resource
		// we can handle with the file service, we can only "Save As..."
		if (this.resource.scheme !== Schemas.untitled && !this.fileService.hasProvider(this.resource)) {
			consoleObservableLogger.debug(`>>> Entering save(group=${group},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting save(group=${group},options=${options})`);
			return this.saveAs(group, options);
		}

		// Normal save
		return this.doSave(options, false, group);
	}

	override saveAs(group: GroupIdentifier, options?: ITextFileSaveOptions): Promise<IUntypedEditorInput | undefined> {
		consoleObservableLogger.debug(`>>> Entering saveAs(group=${group},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting saveAs(group=${group},options=${options})`);
		return this.doSave(options, true, group);
	}

	private async doSave(options: ITextFileSaveOptions | undefined, saveAs: boolean, group: GroupIdentifier | undefined): Promise<IUntypedEditorInput | undefined> {

		// Save / Save As
		let target: URI | undefined;
		if (saveAs) {
			consoleObservableLogger.debug(`>>> Entering doSave(options=${options},saveAs=${saveAs},group=${group})`);
			consoleObservableLogger.debug(`<<< Exiting doSave(options=${options},saveAs=${saveAs},group=${group})`);
			target = await this.textFileService.saveAs(this.resource, undefined, { ...options, suggestedTarget: this.preferredResource });
		} else {
			target = await this.textFileService.save(this.resource, options);
		}

		if (!target) {
			return undefined; // save cancelled
		}

		return { resource: target };
	}

	override async revert(group: GroupIdentifier, options?: IRevertOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering revert(group=${group},options=${options})`);
		await this.textFileService.revert(this.resource, options);
		consoleObservableLogger.debug(`<<< Exiting revert(group=${group},options=${options})`);
	}
}

/**
 * A read-only text editor input whos contents are made of the provided resource that points to an existing
 * code editor model.
 */
export class TextResourceEditorInput extends AbstractTextResourceEditorInput implements ILanguageSupport {

	static readonly ID: string = 'workbench.editors.resourceEditorInput';

	override get typeId(): string {
		return TextResourceEditorInput.ID;
	}

	override get editorId(): string | undefined {
		return DEFAULT_EDITOR_ASSOCIATION.id;
	}

	private cachedModel: TextResourceEditorModel | undefined = undefined;
	private modelReference: Promise<IReference<ITextEditorModel>> | undefined = undefined;

	constructor(
		resource: URI,
		private name: string | undefined,
		private description: string | undefined,
		private preferredLanguageId: string | undefined,
		private preferredContents: string | undefined,
		@ITextModelService private readonly textModelService: ITextModelService,
		@ITextFileService textFileService: ITextFileService,
		@IEditorService editorService: IEditorService,
		@IFileService fileService: IFileService,
		@ILabelService labelService: ILabelService,
		@IFilesConfigurationService filesConfigurationService: IFilesConfigurationService,
		@ITextResourceConfigurationService textResourceConfigurationService: ITextResourceConfigurationService,
		@ICustomEditorLabelService customEditorLabelService: ICustomEditorLabelService
	) {
		super(resource, undefined, editorService, textFileService, labelService, fileService, filesConfigurationService, textResourceConfigurationService, customEditorLabelService);
	}

	override getName(): string {
		consoleObservableLogger.debug('>>> Entering getName()');
		consoleObservableLogger.debug('<<< Exiting getName()');
		return this.name || super.getName();
	}

	setName(name: string): void {
		if (this.name !== name) {
			consoleObservableLogger.debug(`>>> Entering setName(name=${name})`);
			this.name = name;

			this._onDidChangeLabel.fire();
			consoleObservableLogger.debug(`<<< Exiting setName(name=${name})`);
		}
	}

	override getDescription(): string | undefined {
		consoleObservableLogger.debug('>>> Entering getDescription()');
		consoleObservableLogger.debug('<<< Exiting getDescription()');
		return this.description;
	}

	setDescription(description: string): void {
		if (this.description !== description) {
			consoleObservableLogger.debug(`>>> Entering setDescription(description=${description})`);
			this.description = description;

			consoleObservableLogger.debug(`setDescription(description=${description}): this.description → ${this.description}`);
			this._onDidChangeLabel.fire();
			consoleObservableLogger.debug(`<<< Exiting setDescription(description=${description})`);
		}
	}

	setLanguageId(languageId: string, source?: string): void {
		consoleObservableLogger.debug(`>>> Entering setLanguageId(languageId=${languageId},source=${source})`);
		this.setPreferredLanguageId(languageId);

		this.cachedModel?.setLanguageId(languageId, source);
		consoleObservableLogger.debug(`<<< Exiting setLanguageId(languageId=${languageId},source=${source})`);
	}

	setPreferredLanguageId(languageId: string): void {
		consoleObservableLogger.debug(`>>> Entering setPreferredLanguageId(languageId=${languageId})`);
		consoleObservableLogger.debug(`setPreferredLanguageId(languageId=${languageId}): this.preferredLanguageId → ${this.preferredLanguageId}`);
		this.preferredLanguageId = languageId;
	}

	setPreferredContents(contents: string): void {
		consoleObservableLogger.debug(`>>> Entering setPreferredContents(contents=${contents})`);
		consoleObservableLogger.debug(`setPreferredContents(contents=${contents}): this.preferredContents → ${this.preferredContents}`);
		this.preferredContents = contents;
	}

	override async resolve(): Promise<ITextEditorModel> {

		// Unset preferred contents and language after resolving
		// once to prevent these properties to stick. We still
		// want the user to change the language in the editor
		// and want to show updated contents (if any) in future
		// `resolve` calls.
		const preferredContents = this.preferredContents;
		consoleObservableLogger.debug(`resolve(): preferredContents → ${preferredContents}`);
		const preferredLanguageId = this.preferredLanguageId;
		consoleObservableLogger.debug(`resolve(): preferredLanguageId → ${preferredLanguageId}`);
		this.preferredContents = undefined;
		this.preferredLanguageId = undefined;
		consoleObservableLogger.debug(`resolve(): this.preferredContents → ${this.preferredContents}`);

		if (!this.modelReference) {
			consoleObservableLogger.debug('>>> Entering resolve()');
			consoleObservableLogger.debug(`resolve(): this.preferredLanguageId → ${this.preferredLanguageId}`);
			consoleObservableLogger.debug('<<< Exiting resolve()');
			this.modelReference = this.textModelService.createModelReference(this.resource);
		}

		const ref = await this.modelReference;

		// Ensure the resolved model is of expected type
		const model = ref.object;
		if (!(model instanceof TextResourceEditorModel)) {
			ref.dispose();
			this.modelReference = undefined;

			consoleObservableLogger.debug(`resolve(): this.modelReference → ${this.modelReference}`);
			throw new Error(`Unexpected model for TextResourceEditorInput: ${this.resource}`);
		}

		this.cachedModel = model;

		consoleObservableLogger.debug(`resolve(): this.cachedModel → ${this.cachedModel}`);
		// Set contents and language if preferred
		if (typeof preferredContents === 'string' || typeof preferredLanguageId === 'string') {
			model.updateTextEditorModel(typeof preferredContents === 'string' ? createTextBufferFactory(preferredContents) : undefined, preferredLanguageId);
		}

		return model;
	}

	override matches(otherInput: EditorInput | IUntypedEditorInput): boolean {
		if (this === otherInput) {
			consoleObservableLogger.debug(`>>> Entering matches(otherInput=${otherInput})`);
			consoleObservableLogger.debug(`<<< Exiting matches(otherInput=${otherInput})`);
			return true;
		}

		if (otherInput instanceof TextResourceEditorInput) {
			return isEqual(otherInput.resource, this.resource);
		}

		if (isResourceEditorInput(otherInput)) {
			return super.matches(otherInput);
		}

		return false;
	}

	override dispose(): void {
		if (this.modelReference) {
			consoleObservableLogger.debug('>>> Entering dispose()');
			this.modelReference.then(ref => ref.dispose());
			consoleObservableLogger.debug('<<< Exiting dispose()');
			this.modelReference = undefined;
		}

		consoleObservableLogger.debug(`dispose(): this.modelReference → ${this.modelReference}`);
		this.cachedModel = undefined;

		consoleObservableLogger.debug(`dispose(): this.cachedModel → ${this.cachedModel}`);
		super.dispose();
	}
}
