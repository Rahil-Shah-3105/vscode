/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationTokenSource } from '../../../../../base/common/cancellation.js';
import { IDisposable, toDisposable } from '../../../../../base/common/lifecycle.js';
import * as nls from '../../../../../nls.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { ICommandService } from '../../../../../platform/commands/common/commands.js';
import { IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { IWorkspaceTrustRequestService } from '../../../../../platform/workspace/common/workspaceTrust.js';
import { KernelPickerMRUStrategy } from '../viewParts/notebookKernelQuickPickStrategy.js';
import { NotebookCellTextModel } from '../../common/model/notebookCellTextModel.js';
import { CellKind, INotebookTextModel, NotebookCellExecutionState } from '../../common/notebookCommon.js';
import { INotebookExecutionService, ICellExecutionParticipant } from '../../common/notebookExecutionService.js';
import { INotebookCellExecution, INotebookExecutionStateService } from '../../common/notebookExecutionStateService.js';
import { INotebookKernelHistoryService, INotebookKernelService } from '../../common/notebookKernelService.js';
import { INotebookLoggingService } from '../../common/notebookLoggingService.js';


export class NotebookExecutionService implements INotebookExecutionService, IDisposable {
	declare _serviceBrand: undefined;
	private _activeProxyKernelExecutionToken: CancellationTokenSource | undefined;

	constructor(
		@ICommandService private readonly _commandService: ICommandService,
		@INotebookKernelService private readonly _notebookKernelService: INotebookKernelService,
		@INotebookKernelHistoryService private readonly _notebookKernelHistoryService: INotebookKernelHistoryService,
		@IWorkspaceTrustRequestService private readonly _workspaceTrustRequestService: IWorkspaceTrustRequestService,
		@INotebookLoggingService private readonly _logService: INotebookLoggingService,
		@INotebookExecutionStateService private readonly _notebookExecutionStateService: INotebookExecutionStateService,
	) {
	}

	async executeNotebookCells(notebook: INotebookTextModel, cells: Iterable<NotebookCellTextModel>, contextKeyService: IContextKeyService): Promise<void> {
		const cellsArr = Array.from(cells)
			.filter(c => c.cellKind === CellKind.Code);
		if (!cellsArr.length) {
			consoleObservableLogger.debug(`>>> Entering executeNotebookCells(notebook=${notebook},cells=${cells},contextKeyService=${contextKeyService})`);
			return;
		}

		this._logService.debug(`Execution`, `${JSON.stringify(cellsArr.map(c => c.handle))}`);
		const message = nls.localize('notebookRunTrust', "Executing a notebook cell will run code from this workspace.");
		consoleObservableLogger.debug(`executeNotebookCells(notebook=${notebook},cells=${cells},contextKeyService=${contextKeyService}): message → ${message}`);
		const trust = await this._workspaceTrustRequestService.requestWorkspaceTrust({ message });
		consoleObservableLogger.debug(`executeNotebookCells(notebook=${notebook},cells=${cells},contextKeyService=${contextKeyService}): trust → ${trust}`);
		if (!trust) {
			return;
		}

		// create cell executions
		const cellExecutions: [NotebookCellTextModel, INotebookCellExecution][] = [];
		for (const cell of cellsArr) {
			const cellExe = this._notebookExecutionStateService.getCellExecution(cell.uri);
			consoleObservableLogger.debug(`executeNotebookCells(notebook=${notebook},cells=${cells},contextKeyService=${contextKeyService}): cellExe → ${cellExe}`);
			if (!!cellExe) {
				continue;
			}
			cellExecutions.push([cell, this._notebookExecutionStateService.createCellExecution(notebook.uri, cell.handle)]);
		}

		const kernel = await KernelPickerMRUStrategy.resolveKernel(notebook, this._notebookKernelService, this._notebookKernelHistoryService, this._commandService);
		consoleObservableLogger.debug(`executeNotebookCells(notebook=${notebook},cells=${cells},contextKeyService=${contextKeyService}): kernel → ${kernel}`);

		if (!kernel) {
			// clear all pending cell executions
			cellExecutions.forEach(cellExe => cellExe[1].complete({}));
			return;
		}

		this._notebookKernelHistoryService.addMostRecentKernel(kernel);

		// filter cell executions based on selected kernel
		const validCellExecutions: INotebookCellExecution[] = [];
		for (const [cell, cellExecution] of cellExecutions) {
			if (!kernel.supportedLanguages.includes(cell.language)) {
				cellExecution.complete({});
			} else {
				validCellExecutions.push(cellExecution);
			}
		}

		// request execution
		if (validCellExecutions.length > 0) {
			await this.runExecutionParticipants(validCellExecutions);

			this._notebookKernelService.selectKernelForNotebook(kernel, notebook);
			await kernel.executeNotebookCellsRequest(notebook.uri, validCellExecutions.map(c => c.cellHandle));
			// the connecting state can change before the kernel resolves executeNotebookCellsRequest
			const unconfirmed = validCellExecutions.filter(exe => exe.state === NotebookCellExecutionState.Unconfirmed);
			if (unconfirmed.length) {
				this._logService.debug(`Execution`, `Completing unconfirmed executions ${JSON.stringify(unconfirmed.map(exe => exe.cellHandle))}`);
				unconfirmed.forEach(exe => exe.complete({}));
			}
			this._logService.debug(`Execution`, `Completed executions ${JSON.stringify(validCellExecutions.map(exe => exe.cellHandle))}`);
			consoleObservableLogger.debug(`executeNotebookCells(notebook=${notebook},cells=${cells},contextKeyService=${contextKeyService}): unconfirmed → ${unconfirmed}`);
		}
	}

	async cancelNotebookCellHandles(notebook: INotebookTextModel, cells: Iterable<number>): Promise<void> {
		const cellsArr = Array.from(cells);
		consoleObservableLogger.debug(`cancelNotebookCellHandles(notebook=${notebook},cells=${cells}): cellsArr → ${cellsArr}`);
		this._logService.debug(`Execution`, `CancelNotebookCellHandles ${JSON.stringify(cellsArr)}`);
		const kernel = this._notebookKernelService.getSelectedOrSuggestedKernel(notebook);
		consoleObservableLogger.debug(`cancelNotebookCellHandles(notebook=${notebook},cells=${cells}): kernel → ${kernel}`);
		if (kernel) {
			consoleObservableLogger.debug(`>>> Entering cancelNotebookCellHandles(notebook=${notebook},cells=${cells})`);
			consoleObservableLogger.debug(`<<< Exiting cancelNotebookCellHandles(notebook=${notebook},cells=${cells})`);
			await kernel.cancelNotebookCellExecution(notebook.uri, cellsArr);

		}
	}

	async cancelNotebookCells(notebook: INotebookTextModel, cells: Iterable<NotebookCellTextModel>): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering cancelNotebookCells(notebook=${notebook},cells=${cells})`);
		this.cancelNotebookCellHandles(notebook, Array.from(cells, cell => cell.handle));
		consoleObservableLogger.debug(`<<< Exiting cancelNotebookCells(notebook=${notebook},cells=${cells})`);
	}

	private readonly cellExecutionParticipants = new Set<ICellExecutionParticipant>;

	registerExecutionParticipant(participant: ICellExecutionParticipant) {
		consoleObservableLogger.debug(`>>> Entering registerExecutionParticipant(participant=${participant})`);
		this.cellExecutionParticipants.add(participant);
		consoleObservableLogger.debug(`<<< Exiting registerExecutionParticipant(participant=${participant})`);
		return toDisposable(() => this.cellExecutionParticipants.delete(participant));
	}

	private async runExecutionParticipants(executions: INotebookCellExecution[]): Promise<void> {
		for (const participant of this.cellExecutionParticipants) {
			consoleObservableLogger.debug(`>>> Entering runExecutionParticipants(executions=${executions})`);
			consoleObservableLogger.debug(`<<< Exiting runExecutionParticipants(executions=${executions})`);
			await participant.onWillExecuteCell(executions);
		}
		return;
	}

	dispose() {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._activeProxyKernelExecutionToken?.dispose(true);
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}
