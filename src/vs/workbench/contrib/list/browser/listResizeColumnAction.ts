consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { TableColumnResizeQuickPick } from './tableColumnResizeQuickPick.js';
import { Table } from '../../../../base/browser/ui/table/tableWidget.js';
import { IInstantiationService, ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { IListService, WorkbenchListFocusContextKey } from '../../../../platform/list/browser/listService.js';
import { Action2 } from '../../../../platform/actions/common/actions.js';
import { localize } from '../../../../nls.js';

export class ListResizeColumnAction extends Action2 {
	constructor() {
		super({
			id: 'list.resizeColumn',
			title: { value: localize('list.resizeColumn', "Resize Column"), original: 'Resize Column' },
			category: { value: localize('list', "List"), original: 'List' },
			precondition: WorkbenchListFocusContextKey,
			f1: true
		});
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		const listService = accessor.get(IListService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): listService → ${listService}`);
		const instantiationService = accessor.get(IInstantiationService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): instantiationService → ${instantiationService}`);

		const list = listService.lastFocusedList;
		consoleObservableLogger.debug(`run(accessor=${accessor}): list → ${list}`);
		if (list instanceof Table) {
			consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor})`);
			await instantiationService.createInstance(TableColumnResizeQuickPick, list).show();
			consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor})`);
		}
	}
}

