consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../../base/common/event.js';
import { IMarkdownString } from '../../../../base/common/htmlContent.js';
import { Disposable, IReference } from '../../../../base/common/lifecycle.js';
import { basename } from '../../../../base/common/path.js';
import { isEqual } from '../../../../base/common/resources.js';
import { URI } from '../../../../base/common/uri.js';
import { IResolvedTextEditorModel, ITextModelService } from '../../../../editor/common/services/resolverService.js';
import { localize } from '../../../../nls.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { ILabelService } from '../../../../platform/label/common/label.js';
import { IRevertOptions, ISaveOptions } from '../../../common/editor.js';
import { ICustomEditorModel } from './customEditor.js';
import { IExtensionService } from '../../../../workbench/services/extensions/common/extensions.js';
import { ITextFileEditorModel, ITextFileService, TextFileEditorModelState } from '../../../services/textfile/common/textfiles.js';

export class CustomTextEditorModel extends Disposable implements ICustomEditorModel {

	public static async create(
		instantiationService: IInstantiationService,
		viewType: string,
		resource: URI
	): Promise<CustomTextEditorModel> {
		consoleObservableLogger.debug(`>>> Entering create(instantiationService=${instantiationService},viewType=${viewType},resource=${resource})`);
		return instantiationService.invokeFunction(async accessor => {
			const textModelResolverService = accessor.get(ITextModelService);
			const model = await textModelResolverService.createModelReference(resource);
			return instantiationService.createInstance(CustomTextEditorModel, viewType, resource, model);
		});
	}

	private readonly _textFileModel: ITextFileEditorModel | undefined;

	private readonly _onDidChangeOrphaned = this._register(new Emitter<void>());
	public readonly onDidChangeOrphaned = this._onDidChangeOrphaned.event;

	private readonly _onDidChangeReadonly = this._register(new Emitter<void>());
	public readonly onDidChangeReadonly = this._onDidChangeReadonly.event;

	constructor(
		public readonly viewType: string,
		private readonly _resource: URI,
		private readonly _model: IReference<IResolvedTextEditorModel>,
		@ITextFileService private readonly textFileService: ITextFileService,
		@ILabelService private readonly _labelService: ILabelService,
		@IExtensionService extensionService: IExtensionService,
	) {
		super();

		this._register(_model);

		this._textFileModel = this.textFileService.files.get(_resource);
		if (this._textFileModel) {
			this._register(this._textFileModel.onDidChangeOrphaned(() => this._onDidChangeOrphaned.fire()));
			this._register(this._textFileModel.onDidChangeReadonly(() => this._onDidChangeReadonly.fire()));
		}

		this._register(this.textFileService.files.onDidChangeDirty(e => {
			if (isEqual(this.resource, e.resource)) {
				this._onDidChangeDirty.fire();
				this._onDidChangeContent.fire();
			}
		}));

		this._register(extensionService.onWillStop(e => {
			e.veto(true, localize('vetoExtHostRestart', "An extension provided text editor for '{0}' is still open that would close otherwise.", this.name));
		}));
	}

	public get resource() {
		consoleObservableLogger.debug('>>> Entering resource()');
		consoleObservableLogger.debug('<<< Exiting resource()');
		return this._resource;
	}

	public get name() {
		consoleObservableLogger.debug('>>> Entering name()');
		consoleObservableLogger.debug('<<< Exiting name()');
		return basename(this._labelService.getUriLabel(this._resource));
	}

	public isReadonly(): boolean | IMarkdownString {
		consoleObservableLogger.debug('>>> Entering isReadonly()');
		consoleObservableLogger.debug('<<< Exiting isReadonly()');
		return this._model.object.isReadonly();
	}

	public get backupId() {
		consoleObservableLogger.debug('>>> Entering backupId()');
		consoleObservableLogger.debug('<<< Exiting backupId()');
		return undefined;
	}

	public get canHotExit() {
		consoleObservableLogger.debug('>>> Entering canHotExit()');
		consoleObservableLogger.debug('<<< Exiting canHotExit()');
		return true; // ensured via backups from text file models
	}

	public isDirty(): boolean {
		consoleObservableLogger.debug('>>> Entering isDirty()');
		consoleObservableLogger.debug('<<< Exiting isDirty()');
		return this.textFileService.isDirty(this.resource);
	}

	public isOrphaned(): boolean {
		consoleObservableLogger.debug('>>> Entering isOrphaned()');
		consoleObservableLogger.debug('<<< Exiting isOrphaned()');
		return !!this._textFileModel?.hasState(TextFileEditorModelState.ORPHAN);
	}

	private readonly _onDidChangeDirty: Emitter<void> = this._register(new Emitter<void>());
	readonly onDidChangeDirty: Event<void> = this._onDidChangeDirty.event;

	private readonly _onDidChangeContent: Emitter<void> = this._register(new Emitter<void>());
	readonly onDidChangeContent: Event<void> = this._onDidChangeContent.event;

	public async revert(options?: IRevertOptions) {
		consoleObservableLogger.debug(`>>> Entering revert(options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting revert(options=${options})`);
		return this.textFileService.revert(this.resource, options);
	}

	public saveCustomEditor(options?: ISaveOptions): Promise<URI | undefined> {
		consoleObservableLogger.debug(`>>> Entering saveCustomEditor(options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting saveCustomEditor(options=${options})`);
		return this.textFileService.save(this.resource, options);
	}

	public async saveCustomEditorAs(resource: URI, targetResource: URI, options?: ISaveOptions): Promise<boolean> {
		consoleObservableLogger.debug(`>>> Entering saveCustomEditorAs(resource=${resource},targetResource=${targetResource},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting saveCustomEditorAs(resource=${resource},targetResource=${targetResource},options=${options})`);
		return !!await this.textFileService.saveAs(resource, targetResource, options);
	}
}
