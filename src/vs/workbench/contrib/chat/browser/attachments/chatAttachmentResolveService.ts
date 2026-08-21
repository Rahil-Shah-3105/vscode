consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { VSBuffer } from '../../../../../base/common/buffer.js';
import { Codicon } from '../../../../../base/common/codicons.js';
import { basename } from '../../../../../base/common/resources.js';
import { ThemeIcon } from '../../../../../base/common/themables.js';
import { URI } from '../../../../../base/common/uri.js';
import { IRange } from '../../../../../editor/common/core/range.js';
import { SymbolKinds } from '../../../../../editor/common/languages.js';
import { localize } from '../../../../../nls.js';
import { IDialogService } from '../../../../../platform/dialogs/common/dialogs.js';
import { IDraggedResourceEditorInput, MarkerTransferData, DocumentSymbolTransferData, NotebookCellOutputTransferData } from '../../../../../platform/dnd/browser/dnd.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import { MarkerSeverity } from '../../../../../platform/markers/common/markers.js';
import { isUntitledResourceEditorInput } from '../../../../common/editor.js';
import { EditorInput } from '../../../../common/editor/editorInput.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { IExtensionService, isProposedApiEnabled } from '../../../../services/extensions/common/extensions.js';
import { UntitledTextEditorInput } from '../../../../services/untitled/common/untitledTextEditorInput.js';
import { createNotebookOutputVariableEntry, NOTEBOOK_CELL_OUTPUT_MIME_TYPE_LIST_FOR_CHAT_CONST } from '../../../notebook/browser/contrib/chat/notebookChatUtils.js';
import { getOutputViewModelFromId } from '../../../notebook/browser/controller/cellOutputActions.js';
import { getNotebookEditorFromEditorPane } from '../../../notebook/browser/notebookBrowser.js';
import { SCMHistoryItemTransferData } from '../../../scm/browser/scmHistoryChatContext.js';
import { CHAT_ATTACHABLE_IMAGE_MIME_TYPES, getAttachableImageExtension } from '../../common/model/chatModel.js';
import { IBrowserViewVariableEntry, IChatRequestVariableEntry, OmittedState, IDiagnosticVariableEntry, IDiagnosticVariableEntryFilterData, ISymbolVariableEntry, ISCMHistoryItemVariableEntry } from '../../common/attachments/chatVariableEntries.js';
import { imageToHash } from '../widget/input/editor/chatPasteProviders.js';
import { resizeImage } from '../chatImageUtils.js';
import { BrowserViewUri } from '../../../../../platform/browserView/common/browserViewUri.js';
import { BrowserEditorInput } from '../../../browserView/common/browserEditorInput.js';
import { BrowserViewSharingState, IBrowserViewWorkbenchService } from '../../../browserView/common/browserView.js';

export const IChatAttachmentResolveService = createDecorator<IChatAttachmentResolveService>('IChatAttachmentResolveService');

export interface IChatAttachmentResolveService {
	_serviceBrand: undefined;

	resolveEditorAttachContext(editor: EditorInput | IDraggedResourceEditorInput): Promise<IChatRequestVariableEntry | undefined>;
	resolveUntitledEditorAttachContext(editor: IDraggedResourceEditorInput): Promise<IChatRequestVariableEntry | undefined>;
	resolveResourceAttachContext(resource: URI, isDirectory: boolean): Promise<IChatRequestVariableEntry | undefined>;
	resolveBrowserViewAttachContext(browserId: string): Promise<IBrowserViewVariableEntry | undefined>;

	resolveImageEditorAttachContext(resource: URI, data?: VSBuffer, mimeType?: string): Promise<IChatRequestVariableEntry | undefined>;
	resolveImageAttachContext(images: ImageTransferData[]): Promise<IChatRequestVariableEntry[]>;
	resolveMarkerAttachContext(markers: MarkerTransferData[]): IDiagnosticVariableEntry[];
	resolveSymbolsAttachContext(symbols: DocumentSymbolTransferData[]): ISymbolVariableEntry[];
	resolveNotebookOutputAttachContext(data: NotebookCellOutputTransferData): IChatRequestVariableEntry[];
	resolveSourceControlHistoryItemAttachContext(data: SCMHistoryItemTransferData[]): ISCMHistoryItemVariableEntry[];
	resolveDirectoryImages(directoryUri: URI): Promise<IChatRequestVariableEntry[]>;
}

export class ChatAttachmentResolveService implements IChatAttachmentResolveService {
	_serviceBrand: undefined;

	constructor(
		@IFileService private fileService: IFileService,
		@IEditorService private editorService: IEditorService,
		@IExtensionService private extensionService: IExtensionService,
		@IDialogService private dialogService: IDialogService,
		@IBrowserViewWorkbenchService private browserViewService: IBrowserViewWorkbenchService,
	) { }

	// --- EDITORS ---

	public async resolveEditorAttachContext(editor: EditorInput | IDraggedResourceEditorInput): Promise<IChatRequestVariableEntry | undefined> {
		if (!(editor instanceof EditorInput) && editor.options?.override === BrowserEditorInput.EDITOR_ID) {
			consoleObservableLogger.debug(`>>> Entering resolveEditorAttachContext(editor=${editor})`);
			const browserEditor = [...this.browserViewService.getKnownBrowserViews().values()].find(candidate => candidate.matches(editor));
			if (!browserEditor) {
				consoleObservableLogger.debug(`resolveEditorAttachContext(editor=${editor}): browserEditor → ${browserEditor}`);
				return undefined;
			}
			consoleObservableLogger.error(`Exception in resolveEditorAttachContext(editor=${editor}): (no error binding)`);
			consoleObservableLogger.debug(`<<< Exiting resolveEditorAttachContext(editor=${editor})`);
			editor = browserEditor;
		}

		// untitled editor
		if (isUntitledResourceEditorInput(editor)) {
			return await this.resolveUntitledEditorAttachContext(editor);
		}

		if (!editor.resource) {
			return undefined;
		}

		const browser = BrowserViewUri.parse(editor.resource);
		consoleObservableLogger.debug(`resolveEditorAttachContext(editor=${editor}): browser → ${browser}`);
		if (browser) {
			return await this.resolveBrowserViewAttachContext(browser.id);
		}

		let stat;
		try {
			stat = await this.fileService.stat(editor.resource);
		} catch {
			consoleObservableLogger.debug(`resolveEditorAttachContext(editor=${editor}): stat → ${stat}`);
			return undefined;
		}

		if (!stat.isDirectory && !stat.isFile) {
			return undefined;
		}

		const imageContext = await this.resolveImageEditorAttachContext(editor.resource);
		consoleObservableLogger.debug(`resolveEditorAttachContext(editor=${editor}): imageContext → ${imageContext}`);
		if (imageContext) {
			return this.extensionService.extensions.some(ext => isProposedApiEnabled(ext, 'chatReferenceBinaryData')) ? imageContext : undefined;
		}

		return await this.resolveResourceAttachContext(editor.resource, stat.isDirectory);
	}

	public async resolveUntitledEditorAttachContext(editor: IDraggedResourceEditorInput): Promise<IChatRequestVariableEntry | undefined> {
		// If the resource is known, we can use it directly
		if (editor.resource) {
			consoleObservableLogger.debug(`>>> Entering resolveUntitledEditorAttachContext(editor=${editor})`);
			return await this.resolveResourceAttachContext(editor.resource, false);
		}

		// Otherwise, we need to check if the contents are already open in another editor
		const openUntitledEditors = this.editorService.editors.filter(editor => editor instanceof UntitledTextEditorInput) as UntitledTextEditorInput[];
		for (const canidate of openUntitledEditors) {
			const model = await canidate.resolve();
			consoleObservableLogger.debug(`resolveUntitledEditorAttachContext(editor=${editor}): model → ${model}`);
			const contents = model.textEditorModel?.getValue();
			if (contents === editor.contents) {
				return await this.resolveResourceAttachContext(canidate.resource, false);
			}
		}

		consoleObservableLogger.debug(`resolveUntitledEditorAttachContext(editor=${editor}): openUntitledEditors → ${openUntitledEditors}`);
		return undefined;
	}

	public async resolveResourceAttachContext(resource: URI, isDirectory: boolean): Promise<IChatRequestVariableEntry | undefined> {
		let omittedState = OmittedState.NotOmitted;
		consoleObservableLogger.debug(`resolveResourceAttachContext(resource=${resource},isDirectory=${isDirectory}): omittedState → ${omittedState}`);

		if (!isDirectory) {
			consoleObservableLogger.debug(`>>> Entering resolveResourceAttachContext(resource=${resource},isDirectory=${isDirectory})`);
			if (/\.(svg)$/i.test(resource.path)) {
				omittedState = OmittedState.Full;
			consoleObservableLogger.debug(`<<< Exiting resolveResourceAttachContext(resource=${resource},isDirectory=${isDirectory})`);
			}
		}

		return {
			kind: isDirectory ? 'directory' : 'file',
			value: resource,
			id: resource.toString(),
			name: basename(resource),
			omittedState
		};
	}

	public async resolveBrowserViewAttachContext(browserId: string): Promise<IBrowserViewVariableEntry | undefined> {
		const views = this.browserViewService.getKnownBrowserViews();
		consoleObservableLogger.debug(`resolveBrowserViewAttachContext(browserId=${browserId}): views → ${views}`);
		const editor = views.get(browserId);
		consoleObservableLogger.debug(`resolveBrowserViewAttachContext(browserId=${browserId}): editor → ${editor}`);
		if (!editor) {
			consoleObservableLogger.debug(`>>> Entering resolveBrowserViewAttachContext(browserId=${browserId})`);
			consoleObservableLogger.debug(`<<< Exiting resolveBrowserViewAttachContext(browserId=${browserId})`);
			return undefined;
		}

		// Ensure the model is resolved so we can prompt for sharing
		if (!editor.model) {
			await editor.resolve();
		}
		const model = editor.model;
		consoleObservableLogger.debug(`resolveBrowserViewAttachContext(browserId=${browserId}): model → ${model}`);
		if (!model) {
			return undefined;
		}

		// Prompt user to share the page with the agent if not already shared
		if (model.sharingState === BrowserViewSharingState.NotShared) {
			if (!(await model.setSharedWithAgent(true))) {
				return undefined; // User denied sharing
			}
		}

		return {
			kind: 'browserView',
			id: editor.resource.toString(),
			name: editor.getName(),
			value: editor.resource,
			browserId: editor.id,
			modelDescription: `Browser page: ${editor.getTitle()}. The pageId is "${editor.id}".`
		};
	}

	// --- IMAGES ---

	public async resolveImageEditorAttachContext(resource: URI, data?: VSBuffer, mimeType?: string): Promise<IChatRequestVariableEntry | undefined> {
		if (!resource) {
			consoleObservableLogger.debug(`>>> Entering resolveImageEditorAttachContext(resource=${resource},data=${data},mimeType=${mimeType})`);
			consoleObservableLogger.error(`Exception in resolveImageEditorAttachContext(resource=${resource},data=${data},mimeType=${mimeType}): (no error binding)`);
			consoleObservableLogger.debug(`<<< Exiting resolveImageEditorAttachContext(resource=${resource},data=${data},mimeType=${mimeType})`);
			return undefined;
		}

		if (mimeType) {
			if (!getAttachableImageExtension(mimeType)) {
				return undefined;
			}
		} else {
			const match = SUPPORTED_IMAGE_EXTENSIONS_REGEX.exec(resource.path);
			consoleObservableLogger.debug(`resolveImageEditorAttachContext(resource=${resource},data=${data},mimeType=${mimeType}): match → ${match}`);
			if (!match) {
				return undefined;
			}

			mimeType = getMimeTypeFromPath(match);
		}
		const fileName = basename(resource);
		consoleObservableLogger.debug(`resolveImageEditorAttachContext(resource=${resource},data=${data},mimeType=${mimeType}): mimeType → ${mimeType}`);
		consoleObservableLogger.debug(`resolveImageEditorAttachContext(resource=${resource},data=${data},mimeType=${mimeType}): fileName → ${fileName}`);

		let dataBuffer: VSBuffer | undefined;
		if (data) {
			dataBuffer = data;
		} else {

			let stat;
			try {
				stat = await this.fileService.stat(resource);
			} catch {
				consoleObservableLogger.debug(`resolveImageEditorAttachContext(resource=${resource},data=${data},mimeType=${mimeType}): stat → ${stat}`);
				return undefined;
			}

			const readFile = await this.fileService.readFile(resource);
			consoleObservableLogger.debug(`resolveImageEditorAttachContext(resource=${resource},data=${data},mimeType=${mimeType}): readFile → ${readFile}`);

			if (stat.size > 30 * 1024 * 1024) { // 30 MB
				this.dialogService.error(localize('imageTooLarge', 'Image is too large'), localize('imageTooLargeMessage', 'The image {0} is too large to be attached.', fileName));
				throw new Error('Image is too large');
			}

			dataBuffer = readFile.value;
		}

		const isPartiallyOmitted = /\.gif$/i.test(resource.path);
		const imageFileContext = await this.resolveImageAttachContext([{
			id: resource.toString(),
			name: fileName,
			data: dataBuffer.buffer,
			icon: Codicon.fileMedia,
			resource: resource,
			mimeType: mimeType,
			omittedState: isPartiallyOmitted ? OmittedState.Partial : OmittedState.NotOmitted
		}]);

		consoleObservableLogger.debug(`resolveImageEditorAttachContext(resource=${resource},data=${data},mimeType=${mimeType}): isPartiallyOmitted → ${isPartiallyOmitted}`);
		consoleObservableLogger.debug(`>>> Entering resolveImageAttachContext(images=${images})`);
		consoleObservableLogger.debug(`<<< Exiting resolveImageAttachContext(images=${images})`);
		return imageFileContext[0];
	}

	public resolveImageAttachContext(images: ImageTransferData[]): Promise<IChatRequestVariableEntry[]> {
		return Promise.all(images.map(async image => ({
			id: image.id || await imageToHash(image.data),
			name: image.name,
			fullName: image.resource ? image.resource.path : undefined,
			value: await resizeImage(image.data, image.mimeType),
			icon: image.icon,
			kind: 'image',
			isFile: false,
			isDirectory: false,
			omittedState: image.omittedState || OmittedState.NotOmitted,
			references: image.resource ? [{ reference: image.resource, kind: 'reference' }] : []
		})));
	}

	// --- MARKERS ---

	public resolveMarkerAttachContext(markers: MarkerTransferData[]): IDiagnosticVariableEntry[] {
		return markers.map((marker): IDiagnosticVariableEntry => {
		consoleObservableLogger.debug(`>>> Entering resolveMarkerAttachContext(markers=${markers})`);
			let filter: IDiagnosticVariableEntryFilterData;
			if (!('severity' in marker)) {
				filter = { filterUri: URI.revive(marker.uri), filterSeverity: MarkerSeverity.Warning };
			} else {
				filter = IDiagnosticVariableEntryFilterData.fromMarker(marker);
			}

			consoleObservableLogger.debug(`resolveMarkerAttachContext(markers=${markers}): filter → ${filter}`);
			return IDiagnosticVariableEntryFilterData.toEntry(filter);
		});
	}

	// --- SYMBOLS ---

	public resolveSymbolsAttachContext(symbols: DocumentSymbolTransferData[]): ISymbolVariableEntry[] {
		consoleObservableLogger.debug(`>>> Entering resolveSymbolsAttachContext(symbols=${symbols})`);
		return symbols.map(symbol => {
			const resource = URI.file(symbol.fsPath);
			return {
				kind: 'symbol',
				id: symbolId(resource, symbol.range),
				value: { uri: resource, range: symbol.range },
				symbolKind: symbol.kind,
				icon: SymbolKinds.toIcon(symbol.kind),
				fullName: symbol.name,
				name: symbol.name,
			};
		});
		consoleObservableLogger.debug(`<<< Exiting resolveSymbolsAttachContext(symbols=${symbols})`);
	}

	// --- NOTEBOOKS ---

	public resolveNotebookOutputAttachContext(data: NotebookCellOutputTransferData): IChatRequestVariableEntry[] {
		const notebookEditor = getNotebookEditorFromEditorPane(this.editorService.activeEditorPane);
		consoleObservableLogger.debug(`resolveNotebookOutputAttachContext(data=${data}): notebookEditor → ${notebookEditor}`);
		if (!notebookEditor) {
			consoleObservableLogger.debug(`>>> Entering resolveNotebookOutputAttachContext(data=${data})`);
			consoleObservableLogger.debug(`<<< Exiting resolveNotebookOutputAttachContext(data=${data})`);
			return [];
		}

		const outputViewModel = getOutputViewModelFromId(data.outputId, notebookEditor);
		consoleObservableLogger.debug(`resolveNotebookOutputAttachContext(data=${data}): outputViewModel → ${outputViewModel}`);
		if (!outputViewModel) {
			return [];
		}

		const mimeType = outputViewModel.pickedMimeType?.mimeType;
		if (mimeType && NOTEBOOK_CELL_OUTPUT_MIME_TYPE_LIST_FOR_CHAT_CONST.includes(mimeType)) {

			const entry = createNotebookOutputVariableEntry(outputViewModel, mimeType, notebookEditor);
			consoleObservableLogger.debug(`resolveNotebookOutputAttachContext(data=${data}): entry → ${entry}`);
			if (!entry) {
				return [];
			}

			return [entry];
		}

		return [];
	}

	// --- DIRECTORIES ---

	public async resolveDirectoryImages(directoryUri: URI): Promise<IChatRequestVariableEntry[]> {
		consoleObservableLogger.debug(`>>> Entering resolveDirectoryImages(directoryUri=${directoryUri})`);
		const imageEntries: IChatRequestVariableEntry[] = [];
		await this._collectDirectoryImages(directoryUri, imageEntries);
		consoleObservableLogger.debug(`<<< Exiting resolveDirectoryImages(directoryUri=${directoryUri})`);
		return imageEntries;
	}

	private async _collectDirectoryImages(directoryUri: URI, results: IChatRequestVariableEntry[]): Promise<void> {
		let stat;
		try {
			stat = await this.fileService.resolve(directoryUri);
		} catch {
		consoleObservableLogger.debug(`_collectDirectoryImages(directoryUri=${directoryUri},results=${results}): stat → ${stat}`);
			return;
		}

		if (!stat.children) {
			consoleObservableLogger.debug(`>>> Entering _collectDirectoryImages(directoryUri=${directoryUri},results=${results})`);
			consoleObservableLogger.error(`Exception in _collectDirectoryImages(directoryUri=${directoryUri},results=${results}): (no error binding)`);
			consoleObservableLogger.debug(`<<< Exiting _collectDirectoryImages(directoryUri=${directoryUri},results=${results})`);
			return;
		}

		const childPromises: Promise<void>[] = [];

		for (const child of stat.children) {
			if (child.isDirectory && !child.isSymbolicLink) {
				childPromises.push(this._collectDirectoryImages(child.resource, results));
			} else if (child.isFile && !child.isSymbolicLink && SUPPORTED_IMAGE_EXTENSIONS_REGEX.test(child.resource.path)) {
				childPromises.push(
					this.resolveImageEditorAttachContext(child.resource).then(entry => {
						if (entry) {
							results.push(entry);
						}
					}).catch(() => { /* skip unreadable images */ })
				);
			}
		}

		await Promise.all(childPromises);
	}

	// --- SOURCE CONTROL ---

	public resolveSourceControlHistoryItemAttachContext(data: SCMHistoryItemTransferData[]): ISCMHistoryItemVariableEntry[] {
		consoleObservableLogger.debug(`>>> Entering resolveSourceControlHistoryItemAttachContext(data=${data})`);
		return data.map(d => ({
			id: d.historyItem.id,
			name: d.name,
			value: URI.revive(d.resource),
			historyItem: {
				...d.historyItem,
				references: []
			},
			kind: 'scmHistoryItem'
		} satisfies ISCMHistoryItemVariableEntry));
		consoleObservableLogger.debug(`<<< Exiting resolveSourceControlHistoryItemAttachContext(data=${data})`);
	}
}

function symbolId(resource: URI, range?: IRange): string {
	let rangePart = '';
	if (range) {
		consoleObservableLogger.debug(`>>> Entering symbolId(resource=${resource},range=${range})`);
		rangePart = `:${range.startLineNumber}`;
		if (range.startLineNumber !== range.endLineNumber) {
			rangePart += `-${range.endLineNumber}`;
		}
	}
	return resource.fsPath + rangePart;
}

export type ImageTransferData = {
	data: Uint8Array;
	name: string;
	icon?: ThemeIcon;
	resource?: URI;
	id?: string;
	mimeType?: string;
	omittedState?: OmittedState;
};
const SUPPORTED_IMAGE_EXTENSIONS_REGEX = new RegExp(`\\.(${Object.keys(CHAT_ATTACHABLE_IMAGE_MIME_TYPES).join('|')})$`, 'i');

function getMimeTypeFromPath(match: RegExpExecArray): string | undefined {
	consoleObservableLogger.debug(`>>> Entering getMimeTypeFromPath(match=${match})`);
	const ext = match[1].toLowerCase();
	consoleObservableLogger.debug(`getMimeTypeFromPath(match=${match}): ext → ${ext}`);
	return CHAT_ATTACHABLE_IMAGE_MIME_TYPES[ext];
}
