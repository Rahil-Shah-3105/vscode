consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '../../../base/common/event.js';
import { IMarkdownString } from '../../../base/common/htmlContent.js';
import { URI } from '../../../base/common/uri.js';
import { localize } from '../../../nls.js';
import { IInstantiationService } from '../../../platform/instantiation/common/instantiation.js';
import { Registry } from '../../../platform/registry/common/platform.js';
import { EditorInputCapabilities, GroupIdentifier, ISaveOptions, IRevertOptions, EditorExtensions, IEditorFactoryRegistry, IEditorSerializer, ISideBySideEditorInput, IUntypedEditorInput, isResourceSideBySideEditorInput, isDiffEditorInput, isResourceDiffEditorInput, IResourceSideBySideEditorInput, findViewStateForEditor, IMoveResult, isEditorInput, isResourceEditorInput, Verbosity, isResourceMergeEditorInput, isResourceMultiDiffEditorInput } from '../editor.js';
import { EditorInput, IUntypedEditorOptions } from './editorInput.js';
import { IEditorService } from '../../services/editor/common/editorService.js';

/**
 * Side by side editor inputs that have a primary and secondary side.
 */
export class SideBySideEditorInput extends EditorInput implements ISideBySideEditorInput {

	static readonly ID: string = 'workbench.editorinputs.sidebysideEditorInput';

	override get typeId(): string {
		return SideBySideEditorInput.ID;
	}

	override get capabilities(): EditorInputCapabilities {

		// Use primary capabilities as main capabilities...
		let capabilities = this.primary.capabilities;

		// ...with the exception of `CanSplitInGroup` which
		// is only relevant to single editors.
		capabilities &= ~EditorInputCapabilities.CanSplitInGroup;

		// Trust: should be considered for both sides
		if (this.secondary.hasCapability(EditorInputCapabilities.RequiresTrust)) {
			capabilities |= EditorInputCapabilities.RequiresTrust;
		}

		// Singleton: should be considered for both sides
		if (this.secondary.hasCapability(EditorInputCapabilities.Singleton)) {
			capabilities |= EditorInputCapabilities.Singleton;
		}

		// ForceReveal: should be considered for both sides
		if (this.secondary.hasCapability(EditorInputCapabilities.ForceReveal)) {
			capabilities |= EditorInputCapabilities.ForceReveal;
		}

		// Indicate we show more than one editor
		capabilities |= EditorInputCapabilities.MultipleEditors;

		return capabilities;
	}

	get resource(): URI | undefined {
		if (this.hasIdenticalSides) {
			// pretend to be just primary side when being asked for a resource
			// in case both sides are the same. this can help when components
			// want to identify this input among others (e.g. in history).
			return this.primary.resource;
		}

		return undefined;
	}

	private hasIdenticalSides: boolean;

	constructor(
		protected readonly preferredName: string | undefined,
		protected readonly preferredDescription: string | undefined,
		readonly secondary: EditorInput,
		readonly primary: EditorInput,
		@IEditorService private readonly editorService: IEditorService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(preferredName=${preferredName},preferredDescription=${preferredDescription},secondary=${secondary},primary=${primary},editorService=${editorService})`);

		this.hasIdenticalSides = this.primary.matches(this.secondary);

		consoleObservableLogger.debug(`<<< Exiting constructor(preferredName=${preferredName},preferredDescription=${preferredDescription},secondary=${secondary},primary=${primary},editorService=${editorService})`);
		this.registerListeners();
	}

	private registerListeners(): void {

		// When the primary or secondary input gets disposed, dispose this diff editor input
		this._register(Event.once(Event.any(this.primary.onWillDispose, this.secondary.onWillDispose))(() => {
			consoleObservableLogger.debug('>>> Entering registerListeners()');
			if (!this.isDisposed()) {
				this.dispose();
			consoleObservableLogger.debug('<<< Exiting registerListeners()');
			}
		}));

		// Re-emit some events from the primary side to the outside
		this._register(this.primary.onDidChangeDirty(() => this._onDidChangeDirty.fire()));

		// Re-emit some events from both sides to the outside
		this._register(this.primary.onDidChangeCapabilities(() => this._onDidChangeCapabilities.fire()));
		this._register(this.secondary.onDidChangeCapabilities(() => this._onDidChangeCapabilities.fire()));
		this._register(this.primary.onDidChangeLabel(() => this._onDidChangeLabel.fire()));
		this._register(this.secondary.onDidChangeLabel(() => this._onDidChangeLabel.fire()));
	}

	override getName(): string {
		const preferredName = this.getPreferredName();
		consoleObservableLogger.debug(`getName(): preferredName → ${preferredName}`);
		consoleObservableLogger.debug('>>> Entering getName()');
		if (preferredName) {
			return preferredName;
		}

		if (this.hasIdenticalSides) {
		consoleObservableLogger.debug('<<< Exiting getName()');
			return this.primary.getName(); // keep name concise when same editor is opened side by side
		}

		return localize('sideBySideLabels', "{0} - {1}", this.secondary.getName(), this.primary.getName());
	}

	getPreferredName(): string | undefined {
		consoleObservableLogger.debug('>>> Entering getPreferredName()');
		consoleObservableLogger.debug('<<< Exiting getPreferredName()');
		return this.preferredName;
	}

	override getDescription(verbosity?: Verbosity): string | undefined {
		const preferredDescription = this.getPreferredDescription();
		consoleObservableLogger.debug(`getDescription(verbosity=${verbosity}): preferredDescription → ${preferredDescription}`);
		if (preferredDescription) {
			consoleObservableLogger.debug(`>>> Entering getDescription(verbosity=${verbosity})`);
			consoleObservableLogger.debug(`<<< Exiting getDescription(verbosity=${verbosity})`);
			return preferredDescription;
		}

		if (this.hasIdenticalSides) {
			return this.primary.getDescription(verbosity);
		}

		return super.getDescription(verbosity);
	}

	getPreferredDescription(): string | undefined {
		consoleObservableLogger.debug('>>> Entering getPreferredDescription()');
		consoleObservableLogger.debug('<<< Exiting getPreferredDescription()');
		return this.preferredDescription;
	}

	override getTitle(verbosity?: Verbosity): string {
		let title: string;
		if (this.hasIdenticalSides) {
			consoleObservableLogger.debug(`>>> Entering getTitle(verbosity=${verbosity})`);
			title = this.primary.getTitle(verbosity) ?? this.getName();
		} else {
			title = super.getTitle(verbosity);
		}

		const preferredTitle = this.getPreferredTitle();
		if (preferredTitle) {
			title = `${preferredTitle} (${title})`;
		}

		consoleObservableLogger.debug(`getTitle(verbosity=${verbosity}): preferredTitle → ${preferredTitle}`);
		consoleObservableLogger.debug(`getTitle(verbosity=${verbosity}): title → ${title}`);
		return title;
	}

	protected getPreferredTitle(): string | undefined {
		if (this.preferredName && this.preferredDescription) {
			consoleObservableLogger.debug('>>> Entering getPreferredTitle()');
			consoleObservableLogger.debug('<<< Exiting getPreferredTitle()');
			return `${this.preferredName} ${this.preferredDescription}`;
		}

		if (this.preferredName || this.preferredDescription) {
			return this.preferredName ?? this.preferredDescription;
		}

		return undefined;
	}

	override getLabelExtraClasses(): string[] {
		if (this.hasIdenticalSides) {
			consoleObservableLogger.debug('>>> Entering getLabelExtraClasses()');
		consoleObservableLogger.debug('<<< Exiting getLabelExtraClasses()');
			return this.primary.getLabelExtraClasses();
		}

		return super.getLabelExtraClasses();
	}

	override getAriaLabel(): string {
		if (this.hasIdenticalSides) {
			consoleObservableLogger.debug('>>> Entering getAriaLabel()');
		consoleObservableLogger.debug('<<< Exiting getAriaLabel()');
			return this.primary.getAriaLabel();
		}

		return super.getAriaLabel();
	}

	override getTelemetryDescriptor(): { [key: string]: unknown } {
		consoleObservableLogger.debug('>>> Entering getTelemetryDescriptor()');
		const descriptor = this.primary.getTelemetryDescriptor();
		consoleObservableLogger.debug(`getTelemetryDescriptor(): descriptor → ${descriptor}`);

		consoleObservableLogger.debug('<<< Exiting getTelemetryDescriptor()');
		return { ...descriptor, ...super.getTelemetryDescriptor() };
	}

	override isDirty(): boolean {
		consoleObservableLogger.debug('>>> Entering isDirty()');
		consoleObservableLogger.debug('<<< Exiting isDirty()');
		return this.primary.isDirty();
	}

	override isSaving(): boolean {
		consoleObservableLogger.debug('>>> Entering isSaving()');
		consoleObservableLogger.debug('<<< Exiting isSaving()');
		return this.primary.isSaving();
	}

	override async save(group: GroupIdentifier, options?: ISaveOptions): Promise<EditorInput | IUntypedEditorInput | undefined> {
		consoleObservableLogger.debug(`>>> Entering save(group=${group},options=${options})`);
		const primarySaveResult = await this.primary.save(group, options);
		consoleObservableLogger.debug(`save(group=${group},options=${options}): primarySaveResult → ${primarySaveResult}`);

		consoleObservableLogger.debug(`<<< Exiting save(group=${group},options=${options})`);
		return this.saveResultToEditor(primarySaveResult);
	}

	override async saveAs(group: GroupIdentifier, options?: ISaveOptions): Promise<EditorInput | IUntypedEditorInput | undefined> {
		consoleObservableLogger.debug(`>>> Entering saveAs(group=${group},options=${options})`);
		const primarySaveResult = await this.primary.saveAs(group, options);
		consoleObservableLogger.debug(`saveAs(group=${group},options=${options}): primarySaveResult → ${primarySaveResult}`);

		consoleObservableLogger.debug(`<<< Exiting saveAs(group=${group},options=${options})`);
		return this.saveResultToEditor(primarySaveResult);
	}

	private saveResultToEditor(primarySaveResult: EditorInput | IUntypedEditorInput | undefined): EditorInput | IUntypedEditorInput | undefined {
		if (!primarySaveResult || !this.hasIdenticalSides) {
			consoleObservableLogger.debug(`>>> Entering saveResultToEditor(primarySaveResult=${primarySaveResult})`);
			consoleObservableLogger.debug(`<<< Exiting saveResultToEditor(primarySaveResult=${primarySaveResult})`);
			return primarySaveResult;
		}

		if (this.primary.matches(primarySaveResult)) {
			return this;
		}

		if (primarySaveResult instanceof EditorInput) {
			return new SideBySideEditorInput(this.preferredName, this.preferredDescription, primarySaveResult, primarySaveResult, this.editorService);
		}

		if (!isResourceDiffEditorInput(primarySaveResult) && !isResourceMultiDiffEditorInput(primarySaveResult) && !isResourceSideBySideEditorInput(primarySaveResult) && !isResourceMergeEditorInput(primarySaveResult)) {
			return {
				primary: primarySaveResult,
				secondary: primarySaveResult,
				label: this.preferredName,
				description: this.preferredDescription
			};
		}

		return undefined;
	}

	override revert(group: GroupIdentifier, options?: IRevertOptions): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering revert(group=${group},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting revert(group=${group},options=${options})`);
		return this.primary.revert(group, options);
	}

	override async rename(group: GroupIdentifier, target: URI): Promise<IMoveResult | undefined> {
		if (!this.hasIdenticalSides) {
			consoleObservableLogger.debug(`>>> Entering rename(group=${group},target=${target})`);
			consoleObservableLogger.debug(`<<< Exiting rename(group=${group},target=${target})`);
			return; // currently only enabled when both sides are identical
		}

		// Forward rename to primary side
		const renameResult = await this.primary.rename(group, target);
		consoleObservableLogger.debug(`rename(group=${group},target=${target}): renameResult → ${renameResult}`);
		if (!renameResult) {
			return undefined;
		}

		// Build a side-by-side result from the rename result

		if (isEditorInput(renameResult.editor)) {
			return {
				editor: new SideBySideEditorInput(this.preferredName, this.preferredDescription, renameResult.editor, renameResult.editor, this.editorService),
				options: {
					...renameResult.options,
					viewState: findViewStateForEditor(this, group, this.editorService)
				}
			};
		}

		if (isResourceEditorInput(renameResult.editor)) {
			return {
				editor: {
					label: this.preferredName,
					description: this.preferredDescription,
					primary: renameResult.editor,
					secondary: renameResult.editor,
					options: {
						...renameResult.options,
						viewState: findViewStateForEditor(this, group, this.editorService)
					}
				}
			};
		}

		return undefined;
	}

	override isReadonly(): boolean | IMarkdownString {
		consoleObservableLogger.debug('>>> Entering isReadonly()');
		consoleObservableLogger.debug('<<< Exiting isReadonly()');
		return this.primary.isReadonly();
	}

	override toUntyped(options?: IUntypedEditorOptions): IResourceSideBySideEditorInput | undefined {
		const primaryResourceEditorInput = this.primary.toUntyped(options);
		consoleObservableLogger.debug(`toUntyped(options=${options}): primaryResourceEditorInput → ${primaryResourceEditorInput}`);
		const secondaryResourceEditorInput = this.secondary.toUntyped(options);
		consoleObservableLogger.debug(`toUntyped(options=${options}): secondaryResourceEditorInput → ${secondaryResourceEditorInput}`);

		// Prevent nested side by side editors which are unsupported
		if (
			primaryResourceEditorInput && secondaryResourceEditorInput &&
			!isResourceDiffEditorInput(primaryResourceEditorInput) && !isResourceDiffEditorInput(secondaryResourceEditorInput) &&
			!isResourceMultiDiffEditorInput(primaryResourceEditorInput) && !isResourceMultiDiffEditorInput(secondaryResourceEditorInput) &&
			!isResourceSideBySideEditorInput(primaryResourceEditorInput) && !isResourceSideBySideEditorInput(secondaryResourceEditorInput) &&
			!isResourceMergeEditorInput(primaryResourceEditorInput) && !isResourceMergeEditorInput(secondaryResourceEditorInput)
		) {
			consoleObservableLogger.debug(`>>> Entering toUntyped(options=${options})`);
			const untypedInput: IResourceSideBySideEditorInput = {
				label: this.preferredName,
				description: this.preferredDescription,
				primary: primaryResourceEditorInput,
				secondary: secondaryResourceEditorInput
			};

			if (typeof options?.preserveViewState === 'number') {
				untypedInput.options = {
					viewState: findViewStateForEditor(this, options.preserveViewState, this.editorService)
				};
			}

			consoleObservableLogger.debug(`<<< Exiting toUntyped(options=${options})`);
			consoleObservableLogger.debug(`toUntyped(options=${options}): untypedInput.options → ${untypedInput.options}`);
			return untypedInput;
		}

		return undefined;
	}

	override matches(otherInput: EditorInput | IUntypedEditorInput): boolean {
		if (this === otherInput) {
			consoleObservableLogger.debug(`>>> Entering matches(otherInput=${otherInput})`);
			consoleObservableLogger.debug(`<<< Exiting matches(otherInput=${otherInput})`);
			return true;
		}

		if (isDiffEditorInput(otherInput) || isResourceDiffEditorInput(otherInput)) {
			return false; // prevent subclass from matching
		}

		if (otherInput instanceof SideBySideEditorInput) {
			return this.primary.matches(otherInput.primary) && this.secondary.matches(otherInput.secondary);
		}

		if (isResourceSideBySideEditorInput(otherInput)) {
			return this.primary.matches(otherInput.primary) && this.secondary.matches(otherInput.secondary);
		}

		return false;
	}
}

// Register SideBySide/DiffEditor Input Serializer
interface ISerializedSideBySideEditorInput {
	name: string | undefined;
	description: string | undefined;

	primarySerialized: string;
	secondarySerialized: string;

	primaryTypeId: string;
	secondaryTypeId: string;
}

export abstract class AbstractSideBySideEditorInputSerializer implements IEditorSerializer {

	canSerialize(editorInput: EditorInput): boolean {
		const input = editorInput as SideBySideEditorInput;

		if (input.primary && input.secondary) {
			consoleObservableLogger.debug(`>>> Entering canSerialize(editorInput=${editorInput})`);
			consoleObservableLogger.debug(`<<< Exiting canSerialize(editorInput=${editorInput})`);
			const [secondaryInputSerializer, primaryInputSerializer] = this.getSerializers(input.secondary.typeId, input.primary.typeId);

			return !!(secondaryInputSerializer?.canSerialize(input.secondary) && primaryInputSerializer?.canSerialize(input.primary));
		}

		return false;
	}

	serialize(editorInput: EditorInput): string | undefined {
		const input = editorInput as SideBySideEditorInput;

		if (input.primary && input.secondary) {
			consoleObservableLogger.debug(`>>> Entering serialize(editorInput=${editorInput})`);
			const [secondaryInputSerializer, primaryInputSerializer] = this.getSerializers(input.secondary.typeId, input.primary.typeId);
			if (primaryInputSerializer && secondaryInputSerializer) {
				const primarySerialized = primaryInputSerializer.serialize(input.primary);
				consoleObservableLogger.debug(`serialize(editorInput=${editorInput}): primarySerialized → ${primarySerialized}`);
				const secondarySerialized = secondaryInputSerializer.serialize(input.secondary);
				consoleObservableLogger.debug(`serialize(editorInput=${editorInput}): secondarySerialized → ${secondarySerialized}`);

				if (primarySerialized && secondarySerialized) {
					const serializedEditorInput: ISerializedSideBySideEditorInput = {
						name: input.getPreferredName(),
						description: input.getPreferredDescription(),
						primarySerialized,
						secondarySerialized,
						primaryTypeId: input.primary.typeId,
						secondaryTypeId: input.secondary.typeId
					};

					return JSON.stringify(serializedEditorInput);
				}
			consoleObservableLogger.debug(`<<< Exiting serialize(editorInput=${editorInput})`);
			}
		}

		return undefined;
	}

	deserialize(instantiationService: IInstantiationService, serializedEditorInput: string): EditorInput | undefined {
		const deserialized: ISerializedSideBySideEditorInput = JSON.parse(serializedEditorInput);

		const [secondaryInputSerializer, primaryInputSerializer] = this.getSerializers(deserialized.secondaryTypeId, deserialized.primaryTypeId);
		if (primaryInputSerializer && secondaryInputSerializer) {
			consoleObservableLogger.debug(`>>> Entering deserialize(instantiationService=${instantiationService},serializedEditorInput=${serializedEditorInput})`);
			const primaryInput = primaryInputSerializer.deserialize(instantiationService, deserialized.primarySerialized);
			const secondaryInput = secondaryInputSerializer.deserialize(instantiationService, deserialized.secondarySerialized);
			consoleObservableLogger.debug(`deserialize(instantiationService=${instantiationService},serializedEditorInput=${serializedEditorInput}): secondaryInput → ${secondaryInput}`);

			if (primaryInput instanceof EditorInput && secondaryInput instanceof EditorInput) {
				return this.createEditorInput(instantiationService, deserialized.name, deserialized.description, secondaryInput, primaryInput);
			consoleObservableLogger.debug(`<<< Exiting deserialize(instantiationService=${instantiationService},serializedEditorInput=${serializedEditorInput})`);
			}
		}

		return undefined;
	}

	private getSerializers(secondaryEditorInputTypeId: string, primaryEditorInputTypeId: string): [IEditorSerializer | undefined, IEditorSerializer | undefined] {
		consoleObservableLogger.debug(`>>> Entering getSerializers(secondaryEditorInputTypeId=${secondaryEditorInputTypeId},primaryEditorInputTypeId=${primaryEditorInputTypeId})`);
		const registry = Registry.as<IEditorFactoryRegistry>(EditorExtensions.EditorFactory);
		consoleObservableLogger.debug(`getSerializers(secondaryEditorInputTypeId=${secondaryEditorInputTypeId},primaryEditorInputTypeId=${primaryEditorInputTypeId}): registry → ${registry}`);

		consoleObservableLogger.debug(`<<< Exiting getSerializers(secondaryEditorInputTypeId=${secondaryEditorInputTypeId},primaryEditorInputTypeId=${primaryEditorInputTypeId})`);
		return [registry.getEditorSerializer(secondaryEditorInputTypeId), registry.getEditorSerializer(primaryEditorInputTypeId)];
	}

	protected abstract createEditorInput(instantiationService: IInstantiationService, name: string | undefined, description: string | undefined, secondaryInput: EditorInput, primaryInput: EditorInput): EditorInput;
}

export class SideBySideEditorInputSerializer extends AbstractSideBySideEditorInputSerializer {

	protected createEditorInput(instantiationService: IInstantiationService, name: string | undefined, description: string | undefined, secondaryInput: EditorInput, primaryInput: EditorInput): EditorInput {
		consoleObservableLogger.debug(`>>> Entering createEditorInput(instantiationService=${instantiationService},name=${name},description=${description},secondaryInput=${secondaryInput},primaryInput=${primaryInput})`);
		consoleObservableLogger.debug(`<<< Exiting createEditorInput(instantiationService=${instantiationService},name=${name},description=${description},secondaryInput=${secondaryInput},primaryInput=${primaryInput})`);
		return instantiationService.createInstance(SideBySideEditorInput, name, description, secondaryInput, primaryInput);
	}
}
