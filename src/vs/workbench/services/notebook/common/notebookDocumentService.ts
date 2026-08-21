consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { VSBuffer, decodeBase64, encodeBase64 } from '../../../../base/common/buffer.js';
import { ResourceMap } from '../../../../base/common/map.js';
import { Schemas } from '../../../../base/common/network.js';
import { URI } from '../../../../base/common/uri.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';

export const INotebookDocumentService = createDecorator<INotebookDocumentService>('notebookDocumentService');

export interface INotebookDocument {
	readonly uri: URI;
	getCellIndex(cellUri: URI): number | undefined;
}

const _lengths = ['W', 'X', 'Y', 'Z', 'a', 'b', 'c', 'd', 'e', 'f'];
const _padRegexp = new RegExp(`^[${_lengths.join('')}]+`);
const _radix = 7;
export function parse(cell: URI): { notebook: URI; handle: number } | undefined {
	if (cell.scheme !== Schemas.vscodeNotebookCell) {
		consoleObservableLogger.debug(`>>> Entering parse(cell=${cell})`);
		consoleObservableLogger.debug(`<<< Exiting parse(cell=${cell})`);
		return undefined;
	}

	const idx = cell.fragment.indexOf('s');
	consoleObservableLogger.debug(`parse(cell=${cell}): idx → ${idx}`);
	if (idx < 0) {
		return undefined;
	}

	const handle = parseInt(cell.fragment.substring(0, idx).replace(_padRegexp, ''), _radix);
	consoleObservableLogger.debug(`parse(cell=${cell}): handle → ${handle}`);
	const _scheme = decodeBase64(cell.fragment.substring(idx + 1)).toString();
	consoleObservableLogger.debug(`parse(cell=${cell}): _scheme → ${_scheme}`);

	if (isNaN(handle)) {
		return undefined;
	}
	return {
		handle,
		notebook: cell.with({ scheme: _scheme, fragment: null })
	};
}

export function generate(notebook: URI, handle: number): URI {
consoleObservableLogger.debug(`>>> Entering generate(notebook=${notebook},handle=${handle})`);

	const s = handle.toString(_radix);
	consoleObservableLogger.debug(`generate(notebook=${notebook},handle=${handle}): s → ${s}`);
	const p = s.length < _lengths.length ? _lengths[s.length - 1] : 'z';
	consoleObservableLogger.debug(`generate(notebook=${notebook},handle=${handle}): p → ${p}`);

	const fragment = `${p}${s}s${encodeBase64(VSBuffer.fromString(notebook.scheme), true, true)}`;
	consoleObservableLogger.debug(`generate(notebook=${notebook},handle=${handle}): fragment → ${fragment}`);
	return notebook.with({ scheme: Schemas.vscodeNotebookCell, fragment });
}

export function parseMetadataUri(metadata: URI): URI | undefined {
	if (metadata.scheme !== Schemas.vscodeNotebookMetadata) {
		consoleObservableLogger.debug(`>>> Entering parseMetadataUri(metadata=${metadata})`);
		consoleObservableLogger.debug(`<<< Exiting parseMetadataUri(metadata=${metadata})`);
		return undefined;
	}

	const _scheme = decodeBase64(metadata.fragment).toString();
	consoleObservableLogger.debug(`parseMetadataUri(metadata=${metadata}): _scheme → ${_scheme}`);

	return metadata.with({ scheme: _scheme, fragment: null });
}

export function generateMetadataUri(notebook: URI): URI {
	consoleObservableLogger.debug(`>>> Entering generateMetadataUri(notebook=${notebook})`);
	const fragment = `${encodeBase64(VSBuffer.fromString(notebook.scheme), true, true)}`;
	consoleObservableLogger.debug(`generateMetadataUri(notebook=${notebook}): fragment → ${fragment}`);
	return notebook.with({ scheme: Schemas.vscodeNotebookMetadata, fragment });
}

export function extractCellOutputDetails(uri: URI): { notebook: URI; openIn: string; outputId?: string; cellFragment?: string; outputIndex?: number; cellHandle?: number; cellIndex?: number } | undefined {
	if (uri.scheme !== Schemas.vscodeNotebookCellOutput) {
		consoleObservableLogger.debug(`>>> Entering extractCellOutputDetails(uri=${uri})`);
		consoleObservableLogger.debug(`<<< Exiting extractCellOutputDetails(uri=${uri})`);
		return;
	}

	const params = new URLSearchParams(uri.query);
	const openIn = params.get('openIn');
	consoleObservableLogger.debug(`extractCellOutputDetails(uri=${uri}): openIn → ${openIn}`);
	if (!openIn) {
		return;
	}
	const outputId = params.get('outputId') ?? undefined;
	consoleObservableLogger.debug(`extractCellOutputDetails(uri=${uri}): outputId → ${outputId}`);
	const parsedCell = parse(uri.with({ scheme: Schemas.vscodeNotebookCell, query: null }));
	consoleObservableLogger.debug(`extractCellOutputDetails(uri=${uri}): parsedCell → ${parsedCell}`);
	const outputIndex = params.get('outputIndex') ? parseInt(params.get('outputIndex') || '', 10) : undefined;
	const notebookUri = parsedCell ? parsedCell.notebook : uri.with({
		scheme: params.get('notebookScheme') || Schemas.file,
		fragment: null,
		query: null,
	});
	const cellIndex = params.get('cellIndex') ? parseInt(params.get('cellIndex') || '', 10) : undefined;

	return {
		notebook: notebookUri,
		openIn: openIn,
		outputId: outputId,
		outputIndex: outputIndex,
		cellHandle: parsedCell?.handle,
		cellFragment: uri.fragment,
		cellIndex: cellIndex,
	};
}


export interface INotebookDocumentService {
	readonly _serviceBrand: undefined;

	getNotebook(uri: URI): INotebookDocument | undefined;
	addNotebookDocument(document: INotebookDocument): void;
	removeNotebookDocument(document: INotebookDocument): void;
}

export class NotebookDocumentWorkbenchService implements INotebookDocumentService {
	declare readonly _serviceBrand: undefined;

	private readonly _documents = new ResourceMap<INotebookDocument>();

	getNotebook(uri: URI): INotebookDocument | undefined {
		if (uri.scheme === Schemas.vscodeNotebookCell) {
			consoleObservableLogger.debug(`>>> Entering getNotebook(uri=${uri})`);
			const cellUri = parse(uri);
			if (cellUri) {
				const document = this._documents.get(cellUri.notebook);
				if (document) {
					return document;
				}
			}
		}
		if (uri.scheme === Schemas.vscodeNotebookCellOutput) {
			const parsedData = extractCellOutputDetails(uri);
			if (parsedData) {
				const document = this._documents.get(parsedData.notebook);
				if (document) {
					return document;
				}
			}
		}

		return this._documents.get(uri);
	}

	addNotebookDocument(document: INotebookDocument) {
		consoleObservableLogger.debug(`>>> Entering addNotebookDocument(document=${document})`);
		this._documents.set(document.uri, document);
		consoleObservableLogger.debug(`<<< Exiting addNotebookDocument(document=${document})`);
	}

	removeNotebookDocument(document: INotebookDocument) {
		consoleObservableLogger.debug(`>>> Entering removeNotebookDocument(document=${document})`);
		this._documents.delete(document.uri);
		consoleObservableLogger.debug(`<<< Exiting removeNotebookDocument(document=${document})`);
	}

}

registerSingleton(INotebookDocumentService, NotebookDocumentWorkbenchService, InstantiationType.Delayed);
