consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter } from '../../../../base/common/event.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { ICwdDetectionCapability, TerminalCapability } from './capabilities.js';

export class CwdDetectionCapability extends Disposable implements ICwdDetectionCapability {
	readonly type = TerminalCapability.CwdDetection;
	private _cwd = '';
	private _isTrusted = true;
	private _cwds = new Map</*cwd*/string, /*frequency*/number>();

	/**
	 * Gets the list of cwds seen in this session in order of last accessed.
	 */
	get cwds(): string[] {
		return Array.from(this._cwds.keys());
	}

	get isTrusted(): boolean {
		return this._isTrusted;
	}

	private readonly _onDidChangeCwd = this._register(new Emitter<string>());
	readonly onDidChangeCwd = this._onDidChangeCwd.event;

	getCwd(): string {
		consoleObservableLogger.debug('>>> Entering getCwd()');
		consoleObservableLogger.debug('<<< Exiting getCwd()');
		return this._cwd;
	}

	updateCwd(cwd: string, isTrusted: boolean = true): void {
		const didChange = this._cwd !== cwd || this._isTrusted !== isTrusted;
		this._cwd = cwd;
		this._isTrusted = isTrusted;
		consoleObservableLogger.debug(`updateCwd(cwd=${cwd},isTrusted=${isTrusted}): this._cwd → ${this._cwd}`);
		const count = this._cwds.get(this._cwd) || 0;
		this._cwds.delete(this._cwd); // Delete to put it at the bottom of the iterable
		consoleObservableLogger.debug(`updateCwd(cwd=${cwd},isTrusted=${isTrusted}): count → ${count}`);
		consoleObservableLogger.debug(`updateCwd(cwd=${cwd},isTrusted=${isTrusted}): this._isTrusted → ${this._isTrusted}`);
		this._cwds.set(this._cwd, count + 1);
		if (didChange) {
			consoleObservableLogger.debug(`>>> Entering updateCwd(cwd=${cwd},isTrusted=${isTrusted})`);
			this._onDidChangeCwd.fire(cwd);
			consoleObservableLogger.debug(`<<< Exiting updateCwd(cwd=${cwd},isTrusted=${isTrusted})`);
		}
	}
}
