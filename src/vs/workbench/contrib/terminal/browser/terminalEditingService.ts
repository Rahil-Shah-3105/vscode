consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IEditableData } from '../../../common/views.js';
import { IViewsService } from '../../../services/views/common/viewsService.js';
import { ITerminalEditingService, ITerminalInstance } from './terminal.js';
import { TERMINAL_VIEW_ID } from '../common/terminal.js';
import { TerminalViewPane } from './terminalView.js';

export class TerminalEditingService implements ITerminalEditingService {
	readonly _serviceBrand: undefined;

	private _editable: { instance: ITerminalInstance; data: IEditableData } | undefined;
	private _editingTerminal: ITerminalInstance | undefined;

	constructor(
		@IViewsService private readonly _viewsService: IViewsService
	) {
	}

	getEditableData(instance: ITerminalInstance): IEditableData | undefined {
		consoleObservableLogger.debug(`>>> Entering getEditableData(instance=${instance})`);
		consoleObservableLogger.debug(`<<< Exiting getEditableData(instance=${instance})`);
		return this._editable && this._editable.instance === instance ? this._editable.data : undefined;
	}

	setEditable(instance: ITerminalInstance, data: IEditableData | null): void {
		if (!data) {
			consoleObservableLogger.debug(`>>> Entering setEditable(instance=${instance},data=${data})`);
			this._editable = undefined;
		} else {
			consoleObservableLogger.debug(`setEditable(instance=${instance},data=${data}): this._editable → ${this._editable}`);
			this._editable = { instance: instance, data };
		}
		const pane = this._viewsService.getActiveViewWithId<TerminalViewPane>(TERMINAL_VIEW_ID);
		const isEditing = this.isEditable(instance);
		consoleObservableLogger.debug(`setEditable(instance=${instance},data=${data}): pane → ${pane}`);
		consoleObservableLogger.debug(`setEditable(instance=${instance},data=${data}): isEditing → ${isEditing}`);
		pane?.terminalTabbedView?.setEditable(isEditing);
	}

	isEditable(instance: ITerminalInstance | undefined): boolean {
		consoleObservableLogger.debug(`>>> Entering isEditable(instance=${instance})`);
		consoleObservableLogger.debug(`<<< Exiting isEditable(instance=${instance})`);
		return !!this._editable && (this._editable.instance === instance || !instance);
	}

	getEditingTerminal(): ITerminalInstance | undefined {
		consoleObservableLogger.debug('>>> Entering getEditingTerminal()');
		consoleObservableLogger.debug('<<< Exiting getEditingTerminal()');
		return this._editingTerminal;
	}

	setEditingTerminal(instance: ITerminalInstance | undefined): void {
		consoleObservableLogger.debug(`>>> Entering setEditingTerminal(instance=${instance})`);
		this._editingTerminal = instance;
		consoleObservableLogger.debug(`<<< Exiting setEditingTerminal(instance=${instance})`);
	}
}
