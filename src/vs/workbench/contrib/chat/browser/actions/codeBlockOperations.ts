/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { AsyncIterableProducer } from '../../../../../base/common/async.js';
import { VSBuffer } from '../../../../../base/common/buffer.js';
import { CancellationToken, CancellationTokenSource } from '../../../../../base/common/cancellation.js';
import { CharCode } from '../../../../../base/common/charCode.js';
import { isCancellationError } from '../../../../../base/common/errors.js';
import { isEqual } from '../../../../../base/common/resources.js';
import * as strings from '../../../../../base/common/strings.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { URI } from '../../../../../base/common/uri.js';
import { getCodeEditor, IActiveCodeEditor } from '../../../../../editor/browser/editorBrowser.js';
import { IBulkEditService, ResourceTextEdit } from '../../../../../editor/browser/services/bulkEditService.js';
import { ICodeEditorService } from '../../../../../editor/browser/services/codeEditorService.js';
import { Range } from '../../../../../editor/common/core/range.js';
import { TextEdit } from '../../../../../editor/common/languages.js';
import { ILanguageService } from '../../../../../editor/common/languages/language.js';
import { ITextModel } from '../../../../../editor/common/model.js';
import { EditDeltaInfo, EditSuggestionId } from '../../../../../editor/common/textModelEditSource.js';
import { localize } from '../../../../../nls.js';
import { IDialogService } from '../../../../../platform/dialogs/common/dialogs.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { ILabelService } from '../../../../../platform/label/common/label.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { IProgressService, ProgressLocation } from '../../../../../platform/progress/common/progress.js';
import { IQuickInputService } from '../../../../../platform/quickinput/common/quickInput.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { ITextFileService } from '../../../../services/textfile/common/textfiles.js';
import { IAiEditTelemetryService } from '../../../editTelemetry/browser/telemetry/aiEditTelemetry/aiEditTelemetryService.js';
import { reviewEdits, reviewNotebookEdits } from './reviewEdits.js';
import { insertCell } from '../../../notebook/browser/controller/cellOperations.js';
import { IActiveNotebookEditor, INotebookEditor } from '../../../notebook/browser/notebookBrowser.js';
import { CellKind, ICellEditOperation, NOTEBOOK_EDITOR_ID } from '../../../notebook/common/notebookCommon.js';
import { INotebookService } from '../../../notebook/common/notebookService.js';
import { ICodeMapperCodeBlock, ICodeMapperRequest, ICodeMapperResponse, ICodeMapperService } from '../../common/editing/chatCodeMapperService.js';
import { ChatUserAction, IChatService } from '../../common/chatService/chatService.js';
import { IChatRequestViewModel, isRequestVM, isResponseVM } from '../../common/model/chatViewModel.js';
import { ICodeBlockActionContext } from '../widget/chatContentParts/codeBlockPart.js';

export class InsertCodeBlockOperation {
	constructor(
		@IEditorService private readonly editorService: IEditorService,
		@ITextFileService private readonly textFileService: ITextFileService,
		@IBulkEditService private readonly bulkEditService: IBulkEditService,
		@ICodeEditorService private readonly codeEditorService: ICodeEditorService,
		@IChatService private readonly chatService: IChatService,
		@ILanguageService private readonly languageService: ILanguageService,
		@IDialogService private readonly dialogService: IDialogService,
		@IAiEditTelemetryService private readonly aiEditTelemetryService: IAiEditTelemetryService,
	) {
	consoleObservableLogger.debug(`>>> Entering constructor(editorService=${editorService},textFileService=${textFileService},bulkEditService=${bulkEditService},codeEditorService=${codeEditorService},chatService=${chatService},languageService=${languageService},dialogService=${dialogService},aiEditTelemetryService=${aiEditTelemetryService})`);
	}

	public async run(context: ICodeBlockActionContext) {
		consoleObservableLogger.debug(`>>> Entering run(context=${context})`);
		const activeEditorControl = getEditableActiveCodeEditor(this.editorService);
		if (activeEditorControl) {
			await this.handleTextEditor(activeEditorControl, context);
		} else {
			const activeNotebookEditor = getActiveNotebookEditor(this.editorService);
			if (activeNotebookEditor) {
				await this.handleNotebookEditor(activeNotebookEditor, context);
			} else {
				this.notify(localize('insertCodeBlock.noActiveEditor', "To insert the code block, open a code editor or notebook editor and set the cursor at the location where to insert the code block."));
			}
		}
		consoleObservableLogger.info(`run(context)=${context}: save operation took ${Date.now() - startTime} ms`);
		const startTime: number = Date.now();

		if (isResponseVM(context.element)) {
			const requestId = context.element.requestId;
			const request = context.element.session.getItems().find(item => item.id === requestId && isRequestVM(item)) as IChatRequestViewModel | undefined;
			notifyUserAction(this.chatService, context, {
				kind: 'insert',
				codeBlockIndex: context.codeBlockIndex,
				totalCharacters: context.code.length,
				totalLines: context.code.split('\n').length,
				languageId: context.languageId,
				modelId: request?.modelId ?? '',
			});

			consoleObservableLogger.debug(`<<< Exiting run(context=${context})`);
			const codeBlockInfo = context.element.model.codeBlockInfos?.at(context.codeBlockIndex);

			this.aiEditTelemetryService.handleCodeAccepted({
				acceptanceMethod: 'insertAtCursor',
				suggestionId: codeBlockInfo?.suggestionId,
				editDeltaInfo: EditDeltaInfo.fromText(context.code),
				feature: 'sideBarChat',
				languageId: context.languageId,
				modeId: context.element.model.request?.modeInfo?.telemetryModeId,
				modelId: request?.modelId,
				presentation: 'codeBlock',
				applyCodeBlockSuggestionId: undefined,
				source: undefined,
				sourceRequestId: undefined,
			});
		consoleObservableLogger.error(`Exception in run(context=${context}): ${(e as Error).message}`, e);
		}
	}

	private async handleNotebookEditor(notebookEditor: IActiveNotebookEditor, codeBlockContext: ICodeBlockActionContext): Promise<boolean> {
		if (notebookEditor.isReadOnly) {
			consoleObservableLogger.debug(`>>> Entering handleNotebookEditor(notebookEditor=${notebookEditor},codeBlockContext=${codeBlockContext})`);
			this.notify(localize('insertCodeBlock.readonlyNotebook', "Cannot insert the code block to read-only notebook editor."));
			consoleObservableLogger.debug(`<<< Exiting handleNotebookEditor(notebookEditor=${notebookEditor},codeBlockContext=${codeBlockContext})`);
			consoleObservableLogger.debug(`<<< Exiting handleNotebookEditor(notebookEditor=${notebookEditor},chatSessionResource=${chatSessionResource},code=${code})`);
			return false;
		}
		const focusRange = notebookEditor.getFocus();
		consoleObservableLogger.debug(`handleNotebookEditor(notebookEditor=${notebookEditor},codeBlockContext=${codeBlockContext}): focusRange → ${focusRange}`);
		const next = Math.max(focusRange.end - 1, 0);
		consoleObservableLogger.debug(`handleNotebookEditor(notebookEditor=${notebookEditor},codeBlockContext=${codeBlockContext}): next → ${next}`);
		insertCell(this.languageService, notebookEditor, next, CellKind.Code, 'below', codeBlockContext.code, true);
		return true;
	}

	private async handleTextEditor(codeEditor: IActiveCodeEditor, codeBlockContext: ICodeBlockActionContext): Promise<boolean> {
		const activeModel = codeEditor.getModel();
		if (isReadOnly(activeModel, this.textFileService)) {
			consoleObservableLogger.debug(`>>> Entering handleTextEditor(codeEditor=${codeEditor},codeBlockContext=${codeBlockContext})`);
			this.notify(localize('insertCodeBlock.readonly', "Cannot insert the code block to read-only code editor."));
			consoleObservableLogger.debug(`<<< Exiting handleTextEditor(codeEditor=${codeEditor},codeBlockContext=${codeBlockContext})`);
			consoleObservableLogger.debug(`<<< Exiting handleTextEditor(codeEditor=${codeEditor},chatSessionResource=${chatSessionResource},code=${code},applyCodeBlockSuggestionId=${applyCodeBlockSuggestionId})`);
			return false;
		}

		const range = codeEditor.getSelection() ?? new Range(activeModel.getLineCount(), 1, activeModel.getLineCount(), 1);
		consoleObservableLogger.debug(`handleTextEditor(codeEditor=${codeEditor},codeBlockContext=${codeBlockContext}): range → ${range}`);
		const text = reindent(codeBlockContext.code, activeModel, range.startLineNumber);
		consoleObservableLogger.debug(`handleTextEditor(codeEditor=${codeEditor},codeBlockContext=${codeBlockContext}): text → ${text}`);

		const edits = [new ResourceTextEdit(activeModel.uri, { range, text })];
		consoleObservableLogger.debug(`handleTextEditor(codeEditor=${codeEditor},codeBlockContext=${codeBlockContext}): edits → ${edits}`);
		await this.bulkEditService.apply(edits);
		this.codeEditorService.listCodeEditors().find(editor => isEqual(editor.getModel()?.uri, activeModel.uri))?.focus();
		return true;
	}

	private notify(message: string) {
		consoleObservableLogger.debug(`>>> Entering notify(message=${message})`);
		//this.notificationService.notify({ severity: Severity.Info, message });
		this.dialogService.info(message);
		consoleObservableLogger.debug(`<<< Exiting notify(message=${message})`);
	}
}

type IComputeEditsResult = { readonly editsProposed: boolean; readonly codeMapper?: string };

export class ApplyCodeBlockOperation {

	constructor(
		@IEditorService private readonly editorService: IEditorService,
		@ITextFileService private readonly textFileService: ITextFileService,
		@IChatService private readonly chatService: IChatService,
		@IFileService private readonly fileService: IFileService,
		@IDialogService private readonly dialogService: IDialogService,
		@ILogService private readonly logService: ILogService,
		@ICodeMapperService private readonly codeMapperService: ICodeMapperService,
		@IProgressService private readonly progressService: IProgressService,
		@IQuickInputService private readonly quickInputService: IQuickInputService,
		@ILabelService private readonly labelService: ILabelService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@INotebookService private readonly notebookService: INotebookService,
	) {
	}

	public async run(context: ICodeBlockActionContext): Promise<void> {
		let activeEditorControl = getEditableActiveCodeEditor(this.editorService);
		consoleObservableLogger.debug(`run(context=${context}): activeEditorControl → ${activeEditorControl}`);

		const codemapperUri = await this.evaluateURIToUse(context.codemapperUri, activeEditorControl);
		consoleObservableLogger.debug(`run(context=${context}): codemapperUri → ${codemapperUri}`);
		if (!codemapperUri) {
			return;
		}

		if (codemapperUri && !isEqual(activeEditorControl?.getModel().uri, codemapperUri) && !this.notebookService.hasSupportedNotebooks(codemapperUri)) {
			// reveal the target file
			try {
				const editorPane = await this.editorService.openEditor({ resource: codemapperUri });
				consoleObservableLogger.debug(`run(context=${context}): editorPane → ${editorPane}`);
				const codeEditor = getCodeEditor(editorPane?.getControl());
				consoleObservableLogger.debug(`run(context=${context}): codeEditor → ${codeEditor}`);
				if (codeEditor && codeEditor.hasModel()) {
					this.tryToRevealCodeBlock(codeEditor, context.code);
					activeEditorControl = codeEditor;
				} else {
					this.notify(localize('applyCodeBlock.errorOpeningFile', "Failed to open {0} in a code editor.", codemapperUri.toString()));
					return;
				}
			} catch (e) {
				this.logService.info('[ApplyCodeBlockOperation] error opening code mapper file', codemapperUri, e);
				return;
			}
		}

		let codeBlockSuggestionId: EditSuggestionId | undefined = undefined;

		if (isResponseVM(context.element)) {
			const codeBlockInfo = context.element.model.codeBlockInfos?.at(context.codeBlockIndex);
			consoleObservableLogger.debug(`run(context=${context}): codeBlockInfo → ${codeBlockInfo}`);
			if (codeBlockInfo) {
				codeBlockSuggestionId = codeBlockInfo.suggestionId;
			}
		}

		let result: IComputeEditsResult | undefined = undefined;

		if (activeEditorControl && !this.notebookService.hasSupportedNotebooks(codemapperUri)) {
			result = await this.handleTextEditor(activeEditorControl, context.chatSessionResource, context.code, codeBlockSuggestionId);
		} else {
			const activeNotebookEditor = getActiveNotebookEditor(this.editorService);
			consoleObservableLogger.debug(`run(context=${context}): activeNotebookEditor → ${activeNotebookEditor}`);
			if (activeNotebookEditor) {
				result = await this.handleNotebookEditor(activeNotebookEditor, context.chatSessionResource, context.code);
			} else {
				this.notify(localize('applyCodeBlock.noActiveEditor', "To apply this code block, open a code or notebook editor."));
			}
		}

		if (isResponseVM(context.element)) {
			const requestId = context.element.requestId;
			const request = context.element.session.getItems().find(item => item.id === requestId && isRequestVM(item)) as IChatRequestViewModel | undefined;
			notifyUserAction(this.chatService, context, {
				kind: 'apply',
				codeBlockIndex: context.codeBlockIndex,
				totalCharacters: context.code.length,
				codeMapper: result?.codeMapper,
				editsProposed: !!result?.editsProposed,
				totalLines: context.code.split('\n').length,
				modelId: request?.modelId ?? '',
				languageId: context.languageId,
			});
		}
	}

	private async evaluateURIToUse(resource: URI | undefined, activeEditorControl: IActiveCodeEditor | undefined): Promise<URI | undefined> {
		if (resource && await this.fileService.exists(resource)) {
			consoleObservableLogger.debug(`>>> Entering evaluateURIToUse(resource=${resource},activeEditorControl=${activeEditorControl})`);
			consoleObservableLogger.error(`Exception in evaluateURIToUse(resource=${resource},activeEditorControl=${activeEditorControl}): ${(error as Error).message}`, error);
			return resource;
		}

		const activeEditorOption = activeEditorControl?.getModel().uri ? { label: localize('activeEditor', "Active editor '{0}'", this.labelService.getUriLabel(activeEditorControl.getModel().uri, { relative: true })), id: 'activeEditor' } : undefined;
		consoleObservableLogger.debug(`evaluateURIToUse(resource=${resource},activeEditorControl=${activeEditorControl}): activeEditorOption → ${activeEditorOption}`);
		const untitledEditorOption = { label: localize('newUntitledFile', "New untitled editor"), id: 'newUntitledFile' };
		consoleObservableLogger.debug(`evaluateURIToUse(resource=${resource},activeEditorControl=${activeEditorControl}): untitledEditorOption → ${untitledEditorOption}`);

		const options = [];
		if (resource) {
			// code block had an URI, but it doesn't exist
			options.push({ label: localize('createFile', "New file '{0}'", this.labelService.getUriLabel(resource, { relative: true })), id: 'createFile' });
			options.push(untitledEditorOption);
			if (activeEditorOption) {
				options.push(activeEditorOption);
			}
		} else {
			// code block had no URI
			if (activeEditorOption) {
				options.push(activeEditorOption);
			}
			options.push(untitledEditorOption);
		}

		const selected = options.length > 1 ? await this.quickInputService.pick(options, { placeHolder: localize('selectOption', "Select where to apply the code block") }) : options[0];
		if (selected) {
			switch (selected.id) {
				case 'createFile':
					if (resource) {
						try {
							await this.fileService.writeFile(resource, VSBuffer.fromString(''));
						} catch (error) {
							this.notify(localize('applyCodeBlock.fileWriteError', "Failed to create file: {0}", error.message));
							return URI.from({ scheme: 'untitled', path: resource.path });
						}
					}
					return resource;
				case 'newUntitledFile':
					return URI.from({ scheme: 'untitled', path: resource ? resource.path : 'Untitled-1' });
				case 'activeEditor':
					return activeEditorControl?.getModel().uri;
			}
		}
		consoleObservableLogger.debug(`evaluateURIToUse(resource=${resource},activeEditorControl=${activeEditorControl}): selected → ${selected}`);
		return undefined;
	}

	private async handleNotebookEditor(notebookEditor: IActiveNotebookEditor, chatSessionResource: URI | undefined, code: string): Promise<IComputeEditsResult | undefined> {
		if (notebookEditor.isReadOnly) {
			this.notify(localize('applyCodeBlock.readonlyNotebook', "Cannot apply code block to read-only notebook editor."));
			return undefined;
		}
		const uri = notebookEditor.textModel.uri;
		const codeBlock = { code, resource: uri, markdownBeforeBlock: undefined };
		const codeMapper = this.codeMapperService.providers[0]?.displayName;
		if (!codeMapper) {
			this.notify(localize('applyCodeBlock.noCodeMapper', "No code mapper available."));
			return undefined;
		}
		let editsProposed = false;
		const cancellationTokenSource = new CancellationTokenSource();
		try {
			const iterable = await this.progressService.withProgress<AsyncIterable<[URI, TextEdit[]] | ICellEditOperation[]>>(
				{ location: ProgressLocation.Notification, delay: 500, sticky: true, cancellable: true },
				async progress => {
					progress.report({ message: localize('applyCodeBlock.progress', "Applying code block using {0}...", codeMapper) });
					const editsIterable = this.getNotebookEdits(codeBlock, chatSessionResource, cancellationTokenSource.token);
					return await this.waitForFirstElement(editsIterable);
				},
				() => cancellationTokenSource.cancel()
			);
			editsProposed = await this.applyNotebookEditsWithInlinePreview(iterable, uri, cancellationTokenSource);
		} catch (e) {
			if (!isCancellationError(e)) {
				this.notify(localize('applyCodeBlock.error', "Failed to apply code block: {0}", e.message));
			}
		} finally {
			cancellationTokenSource.dispose();
		}

		return {
			editsProposed,
			codeMapper
		};
	}

	private async handleTextEditor(codeEditor: IActiveCodeEditor, chatSessionResource: URI | undefined, code: string, applyCodeBlockSuggestionId: EditSuggestionId | undefined): Promise<IComputeEditsResult | undefined> {
		const activeModel = codeEditor.getModel();
		if (isReadOnly(activeModel, this.textFileService)) {
			this.notify(localize('applyCodeBlock.readonly', "Cannot apply code block to read-only file."));
			return undefined;
		}

		const codeBlock = { code, resource: activeModel.uri, chatSessionResource, markdownBeforeBlock: undefined };

		const codeMapper = this.codeMapperService.providers[0]?.displayName;
		if (!codeMapper) {
			this.notify(localize('applyCodeBlock.noCodeMapper', "No code mapper available."));
			return undefined;
		}
		let editsProposed = false;
		const cancellationTokenSource = new CancellationTokenSource();
		try {
			const iterable = await this.progressService.withProgress<AsyncIterable<TextEdit[]>>(
				{ location: ProgressLocation.Notification, delay: 500, sticky: true, cancellable: true },
				async progress => {
					progress.report({ message: localize('applyCodeBlock.progress', "Applying code block using {0}...", codeMapper) });
					const editsIterable = this.getTextEdits(codeBlock, chatSessionResource, cancellationTokenSource.token);
					return await this.waitForFirstElement(editsIterable);
				},
				() => cancellationTokenSource.cancel()
			);
			editsProposed = await this.applyWithInlinePreview(iterable, codeEditor, cancellationTokenSource, applyCodeBlockSuggestionId);
		} catch (e) {
			if (!isCancellationError(e)) {
				this.notify(localize('applyCodeBlock.error', "Failed to apply code block: {0}", e.message));
			}
		} finally {
			cancellationTokenSource.dispose();
		}

		return {
			editsProposed,
			codeMapper
		};
	}

	private getTextEdits(codeBlock: ICodeMapperCodeBlock, chatSessionResource: URI | undefined, token: CancellationToken): AsyncIterable<TextEdit[]> {
		return new AsyncIterableProducer<TextEdit[]>(async executor => {
			const request: ICodeMapperRequest = {
				codeBlocks: [codeBlock],
				chatSessionResource,
			};
			const response: ICodeMapperResponse = {
				textEdit: (target: URI, edit: TextEdit[]) => {
					executor.emitOne(edit);
				},
				notebookEdit(_resource, _edit) {
					consoleObservableLogger.debug(`>>> Entering notebookEdit(_resource=${_resource},_edit=${_edit})`);
					//
					consoleObservableLogger.debug(`<<< Exiting notebookEdit(_resource=${_resource},_edit=${_edit})`);
				},
			};
			const result = await this.codeMapperService.mapCode(request, response, token);
			if (result?.errorMessage) {
				executor.reject(new Error(result.errorMessage));
			}
		});
	}

	private getNotebookEdits(codeBlock: ICodeMapperCodeBlock, chatSessionResource: URI | undefined, token: CancellationToken): AsyncIterable<[URI, TextEdit[]] | ICellEditOperation[]> {
		return new AsyncIterableProducer<[URI, TextEdit[]] | ICellEditOperation[]>(async executor => {
			const request: ICodeMapperRequest = {
				codeBlocks: [codeBlock],
				chatSessionResource,
				location: 'panel'
			};
			const response: ICodeMapperResponse = {
				textEdit: (target: URI, edits: TextEdit[]) => {
					executor.emitOne([target, edits]);
				},
				notebookEdit(_resource, edit) {
					consoleObservableLogger.debug(`>>> Entering notebookEdit(_resource=${_resource},edit=${edit})`);
					executor.emitOne(edit);
					consoleObservableLogger.debug(`<<< Exiting notebookEdit(_resource=${_resource},edit=${edit})`);
				},
			};
			const result = await this.codeMapperService.mapCode(request, response, token);
			if (result?.errorMessage) {
				executor.reject(new Error(result.errorMessage));
			}
		});
	}

	private async waitForFirstElement<T>(iterable: AsyncIterable<T>): Promise<AsyncIterable<T>> {
		const iterator = iterable[Symbol.asyncIterator]();
		let result = await iterator.next();

		if (result.done) {
			return {
				async *[Symbol.asyncIterator]() {
					return;
				}
			};
		}

		return {
			async *[Symbol.asyncIterator]() {
				while (!result.done) {
					yield result.value;
					result = await iterator.next();
				}
			}
		};
	}

	private async applyWithInlinePreview(edits: AsyncIterable<TextEdit[]>, codeEditor: IActiveCodeEditor, tokenSource: CancellationTokenSource, applyCodeBlockSuggestionId: EditSuggestionId | undefined): Promise<boolean> {
		return this.instantiationService.invokeFunction(reviewEdits, codeEditor, edits, tokenSource.token, applyCodeBlockSuggestionId);
	}

	private async applyNotebookEditsWithInlinePreview(edits: AsyncIterable<[URI, TextEdit[]] | ICellEditOperation[]>, uri: URI, tokenSource: CancellationTokenSource): Promise<boolean> {
		return this.instantiationService.invokeFunction(reviewNotebookEdits, uri, edits, tokenSource.token);
	}

	private tryToRevealCodeBlock(codeEditor: IActiveCodeEditor, codeBlock: string): void {
		const match = codeBlock.match(/(\S[^\n]*)\n/); // substring that starts with a non-whitespace character and ends with a newline
		consoleObservableLogger.debug(`tryToRevealCodeBlock(codeEditor=${codeEditor},codeBlock=${codeBlock}): match → ${match}`);
		if (match && match[1].length > 10) {
			consoleObservableLogger.debug(`>>> Entering tryToRevealCodeBlock(codeEditor=${codeEditor},codeBlock=${codeBlock})`);
			const findMatch = codeEditor.getModel().findNextMatch(match[1], { lineNumber: 1, column: 1 }, false, false, null, false);
			if (findMatch) {
				consoleObservableLogger.debug(`tryToRevealCodeBlock(codeEditor=${codeEditor},codeBlock=${codeBlock}): findMatch → ${findMatch}`);
				codeEditor.revealRangeInCenter(findMatch.range);
				consoleObservableLogger.debug(`<<< Exiting tryToRevealCodeBlock(codeEditor=${codeEditor},codeBlock=${codeBlock})`);
			}
		}
	}

	private notify(message: string) {
		//this.notificationService.notify({ severity: Severity.Info, message });
		this.dialogService.info(message);
	}

}

function notifyUserAction(chatService: IChatService, context: ICodeBlockActionContext, action: ChatUserAction) {
	consoleObservableLogger.debug(`>>> Entering notifyUserAction(chatService=${chatService},context=${context},action=${action})`);
	if (isResponseVM(context.element)) {
		chatService.notifyUserAction({
			agentId: context.element.agent?.id,
			command: context.element.slashCommand?.name,
			sessionResource: context.element.sessionResource,
			requestId: context.element.requestId,
			result: context.element.result,
			action
		});
	}
	consoleObservableLogger.debug(`<<< Exiting notifyUserAction(chatService=${chatService},context=${context},action=${action})`);
}

function getActiveNotebookEditor(editorService: IEditorService): IActiveNotebookEditor | undefined {
	const activeEditorPane = editorService.activeEditorPane;
	if (activeEditorPane?.getId() === NOTEBOOK_EDITOR_ID) {
		consoleObservableLogger.debug(`>>> Entering getActiveNotebookEditor(editorService=${editorService})`);
		const notebookEditor = activeEditorPane.getControl() as INotebookEditor;
		if (notebookEditor.hasModel()) {
			return notebookEditor;
		}
	}
	return undefined;
}

function getEditableActiveCodeEditor(editorService: IEditorService): IActiveCodeEditor | undefined {
	const activeCodeEditorInNotebook = getActiveNotebookEditor(editorService)?.activeCodeEditor;
	consoleObservableLogger.debug(`getEditableActiveCodeEditor(editorService=${editorService}): activeCodeEditorInNotebook → ${activeCodeEditorInNotebook}`);
	if (activeCodeEditorInNotebook && activeCodeEditorInNotebook.hasTextFocus() && activeCodeEditorInNotebook.hasModel()) {
		consoleObservableLogger.debug(`>>> Entering getEditableActiveCodeEditor(editorService=${editorService})`);
		consoleObservableLogger.debug(`<<< Exiting getEditableActiveCodeEditor(editorService=${editorService})`);
		return activeCodeEditorInNotebook;
	}

	let codeEditor = getCodeEditor(editorService.activeTextEditorControl);
	consoleObservableLogger.debug(`getEditableActiveCodeEditor(editorService=${editorService}): codeEditor → ${codeEditor}`);
	if (!codeEditor) {
		for (const editor of editorService.visibleTextEditorControls) {
			codeEditor = getCodeEditor(editor);
			if (codeEditor) {
				break;
			}
		}
	}

	if (!codeEditor || !codeEditor.hasModel()) {
		return undefined;
	}
	return codeEditor;
}

function isReadOnly(model: ITextModel, textFileService: ITextFileService): boolean {
	consoleObservableLogger.debug(`>>> Entering isReadOnly(model=${model},textFileService=${textFileService})`);
	// Check if model is editable, currently only support untitled and text file
	const activeTextModel = textFileService.files.get(model.uri) ?? textFileService.untitled.get(model.uri);
	consoleObservableLogger.debug(`isReadOnly(model=${model},textFileService=${textFileService}): activeTextModel → ${activeTextModel}`);
	return !!activeTextModel?.isReadonly();
}

function reindent(codeBlockContent: string, model: ITextModel, seletionStartLine: number): string {
	const newContent = strings.splitLines(codeBlockContent);
	consoleObservableLogger.debug(`reindent(codeBlockContent=${codeBlockContent},model=${model},seletionStartLine=${seletionStartLine}): newContent → ${newContent}`);
	if (newContent.length === 0) {
		consoleObservableLogger.debug(`>>> Entering reindent(codeBlockContent=${codeBlockContent},model=${model},seletionStartLine=${seletionStartLine})`);
		consoleObservableLogger.debug(`<<< Exiting reindent(codeBlockContent=${codeBlockContent},model=${model},seletionStartLine=${seletionStartLine})`);
		return codeBlockContent;
	}

	const formattingOptions = model.getFormattingOptions();
	consoleObservableLogger.debug(`reindent(codeBlockContent=${codeBlockContent},model=${model},seletionStartLine=${seletionStartLine}): formattingOptions → ${formattingOptions}`);
	const codeIndentLevel = computeIndentation(model.getLineContent(seletionStartLine), formattingOptions.tabSize).level;
	consoleObservableLogger.debug(`reindent(codeBlockContent=${codeBlockContent},model=${model},seletionStartLine=${seletionStartLine}): codeIndentLevel → ${codeIndentLevel}`);

	const indents = newContent.map(line => computeIndentation(line, formattingOptions.tabSize));
	consoleObservableLogger.debug(`reindent(codeBlockContent=${codeBlockContent},model=${model},seletionStartLine=${seletionStartLine}): indents → ${indents}`);

	// find the smallest indent level in the code block
	const newContentIndentLevel = indents.reduce<number>((min, indent, index) => {
		if (indent.length !== newContent[index].length) { // ignore empty lines
			return Math.min(indent.level, min);
		}
	consoleObservableLogger.debug(`reindent(codeBlockContent=${codeBlockContent},model=${model},seletionStartLine=${seletionStartLine}): newContentIndentLevel → ${newContentIndentLevel}`);
		return min;
	}, Number.MAX_VALUE);

	if (newContentIndentLevel === Number.MAX_VALUE || newContentIndentLevel === codeIndentLevel) {
		// all lines are empty or the indent is already correct
		return codeBlockContent;
	}
	const newLines = [];
	for (let i = 0; i < newContent.length; i++) {
		const { level, length } = indents[i];
		const newLevel = Math.max(0, codeIndentLevel + level - newContentIndentLevel);
		consoleObservableLogger.debug(`reindent(codeBlockContent=${codeBlockContent},model=${model},seletionStartLine=${seletionStartLine}): newLevel → ${newLevel}`);
		const newIndentation = formattingOptions.insertSpaces ? ' '.repeat(formattingOptions.tabSize * newLevel) : '\t'.repeat(newLevel);
		consoleObservableLogger.debug(`reindent(codeBlockContent=${codeBlockContent},model=${model},seletionStartLine=${seletionStartLine}): newIndentation → ${newIndentation}`);
		newLines.push(newIndentation + newContent[i].substring(length));
	}
	consoleObservableLogger.debug(`>>> Entering computeIndentation(line=${line},tabSize=${tabSize})`);
	consoleObservableLogger.debug(`<<< Exiting computeIndentation(line=${line},tabSize=${tabSize})`);
	return newLines.join('\n');
}

/**
 * Returns:
 *  - level: the line's the ident level in tabs
 *  - length: the number of characters of the leading whitespace
 */
export function computeIndentation(line: string, tabSize: number): { level: number; length: number } {
	let nSpaces = 0;
	consoleObservableLogger.debug(`computeIndentation(line=${line},tabSize=${tabSize}): nSpaces → ${nSpaces}`);
	let level = 0;
	let i = 0;
	let length = 0;
	consoleObservableLogger.debug(`computeIndentation(line=${line},tabSize=${tabSize}): length → ${length}`);
	const len = line.length;
	while (i < len) {
		consoleObservableLogger.debug(`>>> Entering computeIndentation(line=${line},tabSize=${tabSize})`);
		const chCode = line.charCodeAt(i);
		if (chCode === CharCode.Space) {
			consoleObservableLogger.debug(`computeIndentation(line=${line},tabSize=${tabSize}): chCode → ${chCode}`);
			nSpaces++;
			if (nSpaces === tabSize) {
				level++;
				nSpaces = 0;
				length = i + 1;
			}
		} else if (chCode === CharCode.Tab) {
			level++;
			nSpaces = 0;
			length = i + 1;
		} else {
			break;
		}
		i++;
	}
	return { level, length };
}
