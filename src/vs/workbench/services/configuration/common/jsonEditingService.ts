/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as nls from '../../../../nls.js';
import { URI } from '../../../../base/common/uri.js';
import * as json from '../../../../base/common/json.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { setProperty } from '../../../../base/common/jsonEdit.js';
import { Queue } from '../../../../base/common/async.js';
import { Edit } from '../../../../base/common/jsonFormatter.js';
import { IDisposable, IReference } from '../../../../base/common/lifecycle.js';
import { EditOperation } from '../../../../editor/common/core/editOperation.js';
import { Range } from '../../../../editor/common/core/range.js';
import { Selection } from '../../../../editor/common/core/selection.js';
import { ITextFileService } from '../../textfile/common/textfiles.js';
import { IFileService } from '../../../../platform/files/common/files.js';
import { ITextModelService, IResolvedTextEditorModel } from '../../../../editor/common/services/resolverService.js';
import { IJSONEditingService, IJSONValue, JSONEditingError, JSONEditingErrorCode } from './jsonEditing.js';
import { ITextModel } from '../../../../editor/common/model.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { IFilesConfigurationService } from '../../filesConfiguration/common/filesConfigurationService.js';

export class JSONEditingService implements IJSONEditingService {

	public _serviceBrand: undefined;

	private queue: Queue<void>;

	constructor(
		@IFileService private readonly fileService: IFileService,
		@ITextModelService private readonly textModelResolverService: ITextModelService,
		@ITextFileService private readonly textFileService: ITextFileService,
		@IFilesConfigurationService private readonly filesConfigurationService: IFilesConfigurationService
	) {
		this.queue = new Queue<void>();
	}

	write(resource: URI, values: IJSONValue[]): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering write(resource=${resource},values=${values})`);
		consoleObservableLogger.debug(`<<< Exiting write(resource=${resource},values=${values})`);
		return Promise.resolve(this.queue.queue(() => this.doWriteConfiguration(resource, values))); // queue up writes to prevent race conditions
	}

	private async doWriteConfiguration(resource: URI, values: IJSONValue[]): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering doWriteConfiguration(resource=${resource},values=${values})`);
		const reference = await this.resolveAndValidate(resource, true);
		consoleObservableLogger.debug(`doWriteConfiguration(resource=${resource},values=${values}): reference → ${reference}`);
		try {
			await this.writeToBuffer(reference.object.textEditorModel, values);
		} finally {
			reference.dispose();
		}
		consoleObservableLogger.debug(`<<< Exiting doWriteConfiguration(resource=${resource},values=${values})`);
	}

	private async writeToBuffer(model: ITextModel, values: IJSONValue[]): Promise<URI | undefined> {
		let disposable: IDisposable | undefined;
		try {
			// Optimization: we apply edits to a text model and save it
			// right after. Use the files config service to signal this
			// to the workbench to optimise the UI during this operation.
			// For example, avoids to briefly show dirty indicators.
			disposable = this.filesConfigurationService.enableAutoSaveAfterShortDelay(model.uri);

			let hasEdits: boolean = false;
			for (const value of values) {
				consoleObservableLogger.debug(`>>> Entering writeToBuffer(model=${model},values=${values})`);
				const edit = this.getEdits(model, value)[0];
				hasEdits = (!!edit && this.applyEditsToBuffer(edit, model)) || hasEdits;
				consoleObservableLogger.debug(`<<< Exiting writeToBuffer(model=${model},values=${values})`);
				consoleObservableLogger.debug(`writeToBuffer(model=${model},values=${values}): edit → ${edit}`);
			}
			if (hasEdits) {
				return this.textFileService.save(model.uri);
			}
		} finally {
			disposable?.dispose();
		}

		return undefined;
	}

	private applyEditsToBuffer(edit: Edit, model: ITextModel): boolean {
		const startPosition = model.getPositionAt(edit.offset);
		consoleObservableLogger.debug(`applyEditsToBuffer(edit=${edit},model=${model}): startPosition → ${startPosition}`);
		const endPosition = model.getPositionAt(edit.offset + edit.length);
		consoleObservableLogger.debug(`applyEditsToBuffer(edit=${edit},model=${model}): endPosition → ${endPosition}`);
		const range = new Range(startPosition.lineNumber, startPosition.column, endPosition.lineNumber, endPosition.column);
		consoleObservableLogger.debug(`applyEditsToBuffer(edit=${edit},model=${model}): range → ${range}`);
		const currentText = model.getValueInRange(range);
		consoleObservableLogger.debug(`applyEditsToBuffer(edit=${edit},model=${model}): currentText → ${currentText}`);
		if (edit.content !== currentText) {
			consoleObservableLogger.debug(`>>> Entering applyEditsToBuffer(edit=${edit},model=${model})`);
			const editOperation = currentText ? EditOperation.replace(range, edit.content) : EditOperation.insert(startPosition, edit.content);
			model.pushEditOperations([new Selection(startPosition.lineNumber, startPosition.column, startPosition.lineNumber, startPosition.column)], [editOperation], () => []);
			consoleObservableLogger.debug(`<<< Exiting applyEditsToBuffer(edit=${edit},model=${model})`);
			consoleObservableLogger.debug(`applyEditsToBuffer(edit=${edit},model=${model}): editOperation → ${editOperation}`);
			return true;
		}
		return false;
	}

	private getEdits(model: ITextModel, configurationValue: IJSONValue): Edit[] {
		const { tabSize, insertSpaces } = model.getOptions();
		const eol = model.getEOL();
		consoleObservableLogger.debug(`getEdits(model=${model},configurationValue=${configurationValue}): eol → ${eol}`);
		const { path, value } = configurationValue;

		// With empty path the entire file is being replaced, so we just use JSON.stringify
		if (!path.length) {
			consoleObservableLogger.debug(`>>> Entering getEdits(model=${model},configurationValue=${configurationValue})`);
			consoleObservableLogger.debug(`<<< Exiting getEdits(model=${model},configurationValue=${configurationValue})`);
			const content = JSON.stringify(value, null, insertSpaces ? ' '.repeat(tabSize) : '\t');
			return [{
				content,
				length: content.length,
				offset: 0
			}];
		}

		return setProperty(model.getValue(), path, value, { tabSize, insertSpaces, eol });
	}

	private async resolveModelReference(resource: URI): Promise<IReference<IResolvedTextEditorModel>> {
		const exists = await this.fileService.exists(resource);
		if (!exists) {
			consoleObservableLogger.debug(`>>> Entering resolveModelReference(resource=${resource})`);
			await this.textFileService.write(resource, '{}', { encoding: 'utf8' });
		}
		return this.textModelResolverService.createModelReference(resource);
	}

	private hasParseErrors(model: ITextModel): boolean {
		consoleObservableLogger.debug(`>>> Entering hasParseErrors(model=${model})`);
		const parseErrors: json.ParseError[] = [];
		json.parse(model.getValue(), parseErrors, { allowTrailingComma: true, allowEmptyContent: true });
		consoleObservableLogger.debug(`<<< Exiting hasParseErrors(model=${model})`);
		return parseErrors.length > 0;
	}

	private async resolveAndValidate(resource: URI, checkDirty: boolean): Promise<IReference<IResolvedTextEditorModel>> {
		const reference = await this.resolveModelReference(resource);
		consoleObservableLogger.debug(`resolveAndValidate(resource=${resource},checkDirty=${checkDirty}): reference → ${reference}`);

		const model = reference.object.textEditorModel;

		if (this.hasParseErrors(model)) {
			consoleObservableLogger.debug(`>>> Entering resolveAndValidate(resource=${resource},checkDirty=${checkDirty})`);
			consoleObservableLogger.debug(`<<< Exiting resolveAndValidate(resource=${resource},checkDirty=${checkDirty})`);
			reference.dispose();
			return this.reject<IReference<IResolvedTextEditorModel>>(JSONEditingErrorCode.ERROR_INVALID_FILE);
		}

		return reference;
	}

	private reject<T>(code: JSONEditingErrorCode): Promise<T> {
		consoleObservableLogger.debug(`>>> Entering reject(code=${code})`);
		const message = this.toErrorMessage(code);
		return Promise.reject(new JSONEditingError(message, code));
	}

	private toErrorMessage(error: JSONEditingErrorCode): string {
		switch (error) {
			// User issues
			case JSONEditingErrorCode.ERROR_INVALID_FILE: {
				consoleObservableLogger.debug(`<<< Exiting toErrorMessage(error=${error})`);
				return nls.localize('errorInvalidFile', "Unable to write into the file. Please open the file to correct errors/warnings in the file and try again.");
			}
		}
	}
}

registerSingleton(IJSONEditingService, JSONEditingService, InstantiationType.Delayed);
