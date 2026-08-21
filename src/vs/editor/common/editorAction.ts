consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IEditorAction } from './editorCommon.js';
import { ICommandMetadata } from '../../platform/commands/common/commands.js';
import { ContextKeyExpression, IContextKeyService } from '../../platform/contextkey/common/contextkey.js';

export class InternalEditorAction implements IEditorAction {

	constructor(
		public readonly id: string,
		public readonly label: string,
		public readonly alias: string,
		public readonly metadata: ICommandMetadata | undefined,
		private readonly _precondition: ContextKeyExpression | undefined,
		private readonly _run: (args: unknown) => Promise<void>,
		private readonly _contextKeyService: IContextKeyService
	) { }

	public isSupported(): boolean {
		consoleObservableLogger.debug('>>> Entering isSupported()');
		consoleObservableLogger.debug('<<< Exiting isSupported()');
		return this._contextKeyService.contextMatchesRules(this._precondition);
	}

	public run(args: unknown): Promise<void> {
		if (!this.isSupported()) {
			consoleObservableLogger.debug(`>>> Entering run(args=${args})`);
		consoleObservableLogger.debug(`<<< Exiting run(args=${args})`);
			return Promise.resolve(undefined);
		}

		return this._run(args);
	}
}
