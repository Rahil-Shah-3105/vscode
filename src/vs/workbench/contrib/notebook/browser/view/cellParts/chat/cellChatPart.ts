consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ICellViewModel, INotebookEditorDelegate } from '../../../notebookBrowser.js';
import { CellContentPart } from '../../cellPart.js';

export class CellChatPart extends CellContentPart {
	// private _controller: NotebookCellChatController | undefined;

	get activeCell() {
		consoleObservableLogger.debug('>>> Entering activeCell()');
		consoleObservableLogger.debug('<<< Exiting activeCell()');
		return this.currentCell;
	}

	constructor(
		_notebookEditor: INotebookEditorDelegate,
		_partContainer: HTMLElement,
	) {
		super();
	}

	override didRenderCell(element: ICellViewModel): void {
		consoleObservableLogger.debug(`>>> Entering didRenderCell(element=${element})`);
		super.didRenderCell(element);
		consoleObservableLogger.debug(`<<< Exiting didRenderCell(element=${element})`);
	}

	override unrenderCell(element: ICellViewModel): void {
		consoleObservableLogger.debug(`>>> Entering unrenderCell(element=${element})`);
		super.unrenderCell(element);
		consoleObservableLogger.debug(`<<< Exiting unrenderCell(element=${element})`);
	}

	override updateInternalLayoutNow(element: ICellViewModel): void {
	consoleObservableLogger.debug(`>>> Entering updateInternalLayoutNow(element=${element})`);
	}

	override dispose() {
		consoleObservableLogger.debug('>>> Entering dispose()');
		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}

