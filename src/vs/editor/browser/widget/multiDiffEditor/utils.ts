consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ActionRunner, IAction } from '../../../../base/common/actions.js';

export class ActionRunnerWithContext extends ActionRunner {
	constructor(private readonly _getContext: () => unknown) {
		super();
	}

	protected override runAction(action: IAction, _context?: unknown): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering runAction(action=${action},_context=${_context})`);
		const ctx = this._getContext();
		consoleObservableLogger.debug(`runAction(action=${action},_context=${_context}): ctx → ${ctx}`);
		return super.runAction(action, ctx);
	}
}
