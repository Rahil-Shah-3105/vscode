/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { AsyncDataTree } from './asyncDataTree.js';
import { Action } from '../../../common/actions.js';
import * as nls from '../../../../nls.js';
consoleObservableLogger = new ConsoleObservableLogger();

export class CollapseAllAction<TInput, T, TFilterData = void> extends Action {

	constructor(private viewer: AsyncDataTree<TInput, T, TFilterData>, enabled: boolean) {
		super('vs.tree.collapse', nls.localize('collapse all', "Collapse All"), 'collapse-all', enabled);
		consoleObservableLogger.debug(`>>> Entering constructor(enabled=${enabled})`);
		consoleObservableLogger.debug(`<<< Exiting constructor(enabled=${enabled})`);
	}

	override async run(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering run()');
		this.viewer.collapseAll();
		this.viewer.setSelection([]);
		this.viewer.setFocus([]);
		consoleObservableLogger.debug('<<< Exiting run()');
	}
}
