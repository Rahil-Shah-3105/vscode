consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { renderAsPlaintext } from '../../../../../base/browser/markdownRenderer.js';
import { CancellationToken } from '../../../../../base/common/cancellation.js';
import { IOutlineModelService, OutlineModelService } from '../../../../../editor/contrib/documentSymbols/browser/outlineModel.js';
import { localize } from '../../../../../nls.js';
import { ICellViewModel } from '../notebookBrowser.js';
import { getMarkdownHeadersInCell } from './foldingModel.js';
import { OutlineEntry } from './OutlineEntry.js';
import { CellKind } from '../../common/notebookCommon.js';
import { INotebookExecutionStateService } from '../../common/notebookExecutionStateService.js';
import { IRange } from '../../../../../editor/common/core/range.js';
import { SymbolKind } from '../../../../../editor/common/languages.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import { ITextModelService } from '../../../../../editor/common/services/resolverService.js';

export const enum NotebookOutlineConstants {
	NonHeaderOutlineLevel = 7,
}

type entryDesc = {
	name: string;
	range: IRange;
	level: number;
	kind: SymbolKind;
};

function getMarkdownHeadersInCellFallbackToHtmlTags(fullContent: string) {
	consoleObservableLogger.debug(`>>> Entering getMarkdownHeadersInCellFallbackToHtmlTags(fullContent=${fullContent})`);
	const headers = Array.from(getMarkdownHeadersInCell(fullContent));
	if (headers.length) {
		consoleObservableLogger.debug(`getMarkdownHeadersInCellFallbackToHtmlTags(fullContent=${fullContent}): headers → ${headers}`);
		return headers;
	}
	// no markdown syntax headers, try to find html tags
	const match = fullContent.match(/<h([1-6]).*>(.*)<\/h\1>/i);
	if (match) {
		const level = parseInt(match[1]);
		consoleObservableLogger.debug(`getMarkdownHeadersInCellFallbackToHtmlTags(fullContent=${fullContent}): level → ${level}`);
		const text = match[2].trim();
		consoleObservableLogger.debug(`getMarkdownHeadersInCellFallbackToHtmlTags(fullContent=${fullContent}): text → ${text}`);
		headers.push({ depth: level, text });
	}
	consoleObservableLogger.debug(`getMarkdownHeadersInCellFallbackToHtmlTags(fullContent=${fullContent}): match → ${match}`);
	return headers;
}

export const INotebookOutlineEntryFactory = createDecorator<INotebookOutlineEntryFactory>('INotebookOutlineEntryFactory');

export interface INotebookOutlineEntryFactory {
	readonly _serviceBrand: undefined;

	getOutlineEntries(cell: ICellViewModel, index: number): OutlineEntry[];
	cacheSymbols(cell: ICellViewModel, cancelToken: CancellationToken): Promise<void>;
}

export class NotebookOutlineEntryFactory implements INotebookOutlineEntryFactory {

	declare readonly _serviceBrand: undefined;

	private cellOutlineEntryCache: Record<string, entryDesc[]> = {};
	private readonly cachedMarkdownOutlineEntries = new WeakMap<ICellViewModel, { alternativeId: number; headers: { depth: number; text: string }[] }>();
	constructor(
		@INotebookExecutionStateService private readonly executionStateService: INotebookExecutionStateService,
		@IOutlineModelService private readonly outlineModelService: IOutlineModelService,
		@ITextModelService private readonly textModelService: ITextModelService
	) { }

	public getOutlineEntries(cell: ICellViewModel, index: number): OutlineEntry[] {
		const entries: OutlineEntry[] = [];

		const isMarkdown = cell.cellKind === CellKind.Markup;

		// cap the amount of characters that we look at and use the following logic
		// - for MD prefer headings (each header is an entry)
		// - otherwise use the first none-empty line of the cell (MD or code)
		let content = getCellFirstNonEmptyLine(cell);
		consoleObservableLogger.debug(`getOutlineEntries(cell=${cell},index=${index}): content → ${content}`);
		let hasHeader = false;

		if (isMarkdown) {
			consoleObservableLogger.debug(`>>> Entering getOutlineEntries(cell=${cell},index=${index})`);
			const fullContent = cell.getText().substring(0, 10000);
			const cache = this.cachedMarkdownOutlineEntries.get(cell);
			consoleObservableLogger.debug(`getOutlineEntries(cell=${cell},index=${index}): fullContent → ${fullContent}`);
			consoleObservableLogger.debug(`getOutlineEntries(cell=${cell},index=${index}): cache → ${cache}`);
			const headers = cache?.alternativeId === cell.getAlternativeId() ? cache.headers : Array.from(getMarkdownHeadersInCellFallbackToHtmlTags(fullContent));
			this.cachedMarkdownOutlineEntries.set(cell, { alternativeId: cell.getAlternativeId(), headers });
			consoleObservableLogger.debug(`getOutlineEntries(cell=${cell},index=${index}): headers → ${headers}`);

			for (const { depth, text } of headers) {
				hasHeader = true;
				entries.push(new OutlineEntry(index++, depth, cell, text, false, false));
			}

			if (!hasHeader) {
				content = renderAsPlaintext({ value: content });
			consoleObservableLogger.debug(`<<< Exiting getOutlineEntries(cell=${cell},index=${index})`);
			}
		}

		if (!hasHeader) {
			const exeState = !isMarkdown && this.executionStateService.getCellExecution(cell.uri);
			consoleObservableLogger.debug(`getOutlineEntries(cell=${cell},index=${index}): exeState → ${exeState}`);
			let preview = content.trim();
			consoleObservableLogger.debug(`getOutlineEntries(cell=${cell},index=${index}): preview → ${preview}`);

			if (!isMarkdown) {
				const cached = this.cellOutlineEntryCache[cell.id];

				// Gathering symbols from the model is an async operation, but this provider is syncronous.
				// So symbols need to be precached before this function is called to get the full list.
				if (cached) {
					// push code cell entry that is a parent of cached symbols, always necessary. filtering for quickpick done in that provider.
					entries.push(new OutlineEntry(index++, NotebookOutlineConstants.NonHeaderOutlineLevel, cell, preview, !!exeState, exeState ? exeState.isPaused : false));
					cached.forEach((entry) => {
						entries.push(new OutlineEntry(index++, entry.level, cell, entry.name, false, false, entry.range, entry.kind));
					});
				}
			}

			if (entries.length === 0) { // if there are no cached entries, use the first line of the cell as a code cell
				if (preview.length === 0) {
					// empty or just whitespace
					preview = localize('empty', "empty cell");
				}
				entries.push(new OutlineEntry(index++, NotebookOutlineConstants.NonHeaderOutlineLevel, cell, preview, !!exeState, exeState ? exeState.isPaused : false));
			}
		}

		return entries;
	}

	public async cacheSymbols(cell: ICellViewModel, cancelToken: CancellationToken) {
		if (cell.cellKind === CellKind.Markup) {
			return;
		}

		const ref = await this.textModelService.createModelReference(cell.uri);
		try {
			const textModel = ref.object.textEditorModel;
			const outlineModel = await this.outlineModelService.getOrCreate(textModel, cancelToken);
			const entries = createOutlineEntries(outlineModel.getTopLevelSymbols(), 8);
			this.cellOutlineEntryCache[cell.id] = entries;
		} finally {
			ref.dispose();
		}
	}
}

type outlineModel = Awaited<ReturnType<OutlineModelService['getOrCreate']>>;
type documentSymbol = ReturnType<outlineModel['getTopLevelSymbols']>[number];

function createOutlineEntries(symbols: documentSymbol[], level: number): entryDesc[] {
	const entries: entryDesc[] = [];
	symbols.forEach(symbol => {
		consoleObservableLogger.debug(`>>> Entering createOutlineEntries(symbols=${symbols},level=${level})`);
		entries.push({ name: symbol.name, range: symbol.range, level, kind: symbol.kind });
		if (symbol.children) {
			entries.push(...createOutlineEntries(symbol.children, level + 1));
		consoleObservableLogger.debug(`<<< Exiting createOutlineEntries(symbols=${symbols},level=${level})`);
		}
	});
	return entries;
}

function getCellFirstNonEmptyLine(cell: ICellViewModel) {
	consoleObservableLogger.debug(`>>> Entering getCellFirstNonEmptyLine(cell=${cell})`);
	const textBuffer = cell.textBuffer;
	for (let i = 0; i < textBuffer.getLineCount(); i++) {
		const firstNonWhitespace = textBuffer.getLineFirstNonWhitespaceColumn(i + 1);
		consoleObservableLogger.debug(`getCellFirstNonEmptyLine(cell=${cell}): firstNonWhitespace → ${firstNonWhitespace}`);
		const lineLength = textBuffer.getLineLength(i + 1);
		consoleObservableLogger.debug(`getCellFirstNonEmptyLine(cell=${cell}): lineLength → ${lineLength}`);
		if (firstNonWhitespace < lineLength) {
			return textBuffer.getLineContent(i + 1);
		}
	}

	consoleObservableLogger.debug(`<<< Exiting getCellFirstNonEmptyLine(cell=${cell})`);
	return cell.getText().substring(0, 100);
}
