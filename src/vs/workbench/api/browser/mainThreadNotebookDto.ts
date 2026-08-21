/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as extHostProtocol from '../common/extHost.protocol.js';
import * as notebookCommon from '../../contrib/notebook/common/notebookCommon.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { CellExecutionUpdateType } from '../../contrib/notebook/common/notebookExecutionService.js';
import { ICellExecuteUpdate, ICellExecutionComplete } from '../../contrib/notebook/common/notebookExecutionStateService.js';

export namespace NotebookDto {

	export function toNotebookOutputItemDto(item: notebookCommon.IOutputItemDto): extHostProtocol.NotebookOutputItemDto {
		consoleObservableLogger.debug(`>>> Entering toNotebookOutputItemDto(item=${item})`);
		consoleObservableLogger.debug(`<<< Exiting toNotebookOutputItemDto(item=${item})`);
		return {
			mime: item.mime,
			valueBytes: item.data
		};
	}

	export function toNotebookOutputDto(output: notebookCommon.IOutputDto): extHostProtocol.NotebookOutputDto {
		consoleObservableLogger.debug(`>>> Entering toNotebookOutputDto(output=${output})`);
		consoleObservableLogger.debug(`<<< Exiting toNotebookOutputDto(output=${output})`);
		return {
			outputId: output.outputId,
			metadata: output.metadata,
			items: output.outputs.map(toNotebookOutputItemDto)
		};
	}

	export function toNotebookCellDataDto(cell: notebookCommon.ICellDto2): extHostProtocol.NotebookCellDataDto {
		consoleObservableLogger.debug(`>>> Entering toNotebookCellDataDto(cell=${cell})`);
		consoleObservableLogger.debug(`<<< Exiting toNotebookCellDataDto(cell=${cell})`);
		return {
			cellKind: cell.cellKind,
			language: cell.language,
			mime: cell.mime,
			source: cell.source,
			internalMetadata: cell.internalMetadata,
			metadata: cell.metadata,
			outputs: cell.outputs.map(toNotebookOutputDto)
		};
	}

	export function toNotebookDataDto(data: notebookCommon.NotebookData): extHostProtocol.NotebookDataDto {
		consoleObservableLogger.debug(`>>> Entering toNotebookDataDto(data=${data})`);
		consoleObservableLogger.debug(`<<< Exiting toNotebookDataDto(data=${data})`);
		return {
			metadata: data.metadata,
			cells: data.cells.map(toNotebookCellDataDto)
		};
	}

	export function fromNotebookOutputItemDto(item: extHostProtocol.NotebookOutputItemDto): notebookCommon.IOutputItemDto {
		consoleObservableLogger.debug(`>>> Entering fromNotebookOutputItemDto(item=${item})`);
		consoleObservableLogger.debug(`<<< Exiting fromNotebookOutputItemDto(item=${item})`);
		return {
			mime: item.mime,
			data: item.valueBytes
		};
	}

	export function fromNotebookOutputDto(output: extHostProtocol.NotebookOutputDto): notebookCommon.IOutputDto {
		consoleObservableLogger.debug(`>>> Entering fromNotebookOutputDto(output=${output})`);
		consoleObservableLogger.debug(`<<< Exiting fromNotebookOutputDto(output=${output})`);
		return {
			outputId: output.outputId,
			metadata: output.metadata,
			outputs: output.items.map(fromNotebookOutputItemDto)
		};
	}

	export function fromNotebookCellDataDto(cell: extHostProtocol.NotebookCellDataDto): notebookCommon.ICellDto2 {
		consoleObservableLogger.debug(`>>> Entering fromNotebookCellDataDto(cell=${cell})`);
		consoleObservableLogger.debug(`<<< Exiting fromNotebookCellDataDto(cell=${cell})`);
		return {
			cellKind: cell.cellKind,
			language: cell.language,
			mime: cell.mime,
			source: cell.source,
			outputs: cell.outputs.map(fromNotebookOutputDto),
			metadata: cell.metadata,
			internalMetadata: cell.internalMetadata
		};
	}

	export function fromNotebookDataDto(data: extHostProtocol.NotebookDataDto): notebookCommon.NotebookData {
		consoleObservableLogger.debug(`>>> Entering fromNotebookDataDto(data=${data})`);
		consoleObservableLogger.debug(`<<< Exiting fromNotebookDataDto(data=${data})`);
		return {
			metadata: data.metadata,
			cells: data.cells.map(fromNotebookCellDataDto)
		};
	}

	export function toNotebookCellDto(cell: notebookCommon.ICell): extHostProtocol.NotebookCellDto {
		consoleObservableLogger.debug(`>>> Entering toNotebookCellDto(cell=${cell})`);
		consoleObservableLogger.debug(`<<< Exiting toNotebookCellDto(cell=${cell})`);
		return {
			handle: cell.handle,
			uri: cell.uri,
			source: cell.textBuffer.getLinesContent(),
			eol: cell.textBuffer.getEOL(),
			language: cell.language,
			cellKind: cell.cellKind,
			outputs: cell.outputs.map(toNotebookOutputDto),
			metadata: cell.metadata,
			internalMetadata: cell.internalMetadata,
		};
	}

	export function fromCellExecuteUpdateDto(data: extHostProtocol.ICellExecuteUpdateDto): ICellExecuteUpdate {
		if (data.editType === CellExecutionUpdateType.Output) {
			consoleObservableLogger.debug(`>>> Entering fromCellExecuteUpdateDto(data=${data})`);
			return {
				editType: data.editType,
				cellHandle: data.cellHandle,
				append: data.append,
				outputs: data.outputs.map(fromNotebookOutputDto)
			};
		} else if (data.editType === CellExecutionUpdateType.OutputItems) {
			return {
				editType: data.editType,
				append: data.append,
				outputId: data.outputId,
				items: data.items.map(fromNotebookOutputItemDto)
			};
		} else {
			return data;
		}
	}

	export function fromCellExecuteCompleteDto(data: extHostProtocol.ICellExecutionCompleteDto): ICellExecutionComplete {
		consoleObservableLogger.debug(`>>> Entering fromCellExecuteCompleteDto(data=${data})`);
		consoleObservableLogger.debug(`<<< Exiting fromCellExecuteCompleteDto(data=${data})`);
		return data;
	}

	export function fromCellEditOperationDto(edit: extHostProtocol.ICellEditOperationDto): notebookCommon.ICellEditOperation {
		if (edit.editType === notebookCommon.CellEditType.Replace) {
			consoleObservableLogger.debug(`>>> Entering fromCellEditOperationDto(edit=${edit})`);
			return {
				editType: edit.editType,
				index: edit.index,
				count: edit.count,
				cells: edit.cells.map(fromNotebookCellDataDto)
			};
		} else {
			return edit;
		}
	}
}
