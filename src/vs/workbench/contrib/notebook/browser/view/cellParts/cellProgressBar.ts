consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ProgressBar } from '../../../../../../base/browser/ui/progressbar/progressbar.js';
import { defaultProgressBarStyles } from '../../../../../../platform/theme/browser/defaultStyles.js';
import { ICellViewModel } from '../../notebookBrowser.js';
import { CellViewModelStateChangeEvent } from '../../notebookViewEvents.js';
import { CellContentPart } from '../cellPart.js';
import { NotebookCellExecutionState } from '../../../common/notebookCommon.js';
import { ICellExecutionStateChangedEvent, INotebookExecutionStateService } from '../../../common/notebookExecutionStateService.js';

export class CellProgressBar extends CellContentPart {
	private readonly _progressBar: ProgressBar;
	private readonly _collapsedProgressBar: ProgressBar;

	constructor(
		editorContainer: HTMLElement,
		collapsedInputContainer: HTMLElement,
		@INotebookExecutionStateService private readonly _notebookExecutionStateService: INotebookExecutionStateService) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(editorContainer=${editorContainer},collapsedInputContainer=${collapsedInputContainer},_notebookExecutionStateService=${_notebookExecutionStateService})`);

		this._progressBar = this._register(new ProgressBar(editorContainer, defaultProgressBarStyles));
		this._progressBar.hide();

		consoleObservableLogger.debug(`<<< Exiting constructor(editorContainer=${editorContainer},collapsedInputContainer=${collapsedInputContainer},_notebookExecutionStateService=${_notebookExecutionStateService})`);
		this._collapsedProgressBar = this._register(new ProgressBar(collapsedInputContainer, defaultProgressBarStyles));
		this._collapsedProgressBar.hide();
	}

	override didRenderCell(element: ICellViewModel): void {
		consoleObservableLogger.debug(`>>> Entering didRenderCell(element=${element})`);
		this._updateForExecutionState(element);
		consoleObservableLogger.debug(`<<< Exiting didRenderCell(element=${element})`);
	}

	override updateForExecutionState(element: ICellViewModel, e: ICellExecutionStateChangedEvent): void {
		consoleObservableLogger.debug(`>>> Entering updateForExecutionState(element=${element},e=${e})`);
		this._updateForExecutionState(element, e);
		consoleObservableLogger.debug(`<<< Exiting updateForExecutionState(element=${element},e=${e})`);
	}

	override updateState(element: ICellViewModel, e: CellViewModelStateChangeEvent): void {
		if (e.metadataChanged || e.internalMetadataChanged) {
			this._updateForExecutionState(element);
		}

		if (e.inputCollapsedChanged) {
			const exeState = this._notebookExecutionStateService.getCellExecution(element.uri);
			if (element.isInputCollapsed) {
				this._progressBar.hide();
				if (exeState?.state === NotebookCellExecutionState.Executing) {
					this._updateForExecutionState(element);
				}
			} else {
				this._collapsedProgressBar.hide();
				if (exeState?.state === NotebookCellExecutionState.Executing) {
					this._updateForExecutionState(element);
				}
			}
		}
	}

	private _updateForExecutionState(element: ICellViewModel, e?: ICellExecutionStateChangedEvent): void {
		const exeState = e?.changed ?? this._notebookExecutionStateService.getCellExecution(element.uri);
		consoleObservableLogger.debug(`_updateForExecutionState(element=${element},e=${e}): exeState → ${exeState}`);
		const progressBar = element.isInputCollapsed ? this._collapsedProgressBar : this._progressBar;
		if (exeState?.state === NotebookCellExecutionState.Executing && (!exeState.didPause || element.isInputCollapsed)) {
			consoleObservableLogger.debug(`>>> Entering _updateForExecutionState(element=${element},e=${e})`);
			consoleObservableLogger.debug(`<<< Exiting _updateForExecutionState(element=${element},e=${e})`);
			showProgressBar(progressBar);
		} else {
			progressBar.hide();
		}
	}
}

function showProgressBar(progressBar: ProgressBar): void {
	consoleObservableLogger.debug(`>>> Entering showProgressBar(progressBar=${progressBar})`);
	progressBar.infinite().show(500);
	consoleObservableLogger.debug(`<<< Exiting showProgressBar(progressBar=${progressBar})`);
}
