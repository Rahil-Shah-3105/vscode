consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { TimeoutTimer } from '../../../../../base/common/async.js';
import { Disposable, IDisposable } from '../../../../../base/common/lifecycle.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { TerminalShellType } from '../../../../../platform/terminal/common/terminal.js';
import { IExtensionService } from '../../../../services/extensions/common/extensions.js';


export const TERMINAL_SUGGEST_DISCOVERABILITY_KEY = 'terminal.suggest.increasedDiscoverability';
export const TERMINAL_SUGGEST_DISCOVERABILITY_COUNT_KEY = 'terminal.suggest.increasedDiscoverabilityCount';
const TERMINAL_SUGGEST_DISCOVERABILITY_MAX_COUNT = 10;
const TERMINAL_SUGGEST_DISCOVERABILITY_MIN_MS = 10000;

interface ITerminalSuggestShownTracker extends IDisposable {
	getFirstShown(shellType: TerminalShellType): { window: boolean; shell: boolean };
	updateShown(): void;
	resetState(): void;
}

export class TerminalSuggestShownTracker extends Disposable implements ITerminalSuggestShownTracker {
	private _done: boolean;
	private _count: number;
	private _timeout: TimeoutTimer | undefined;
	private _start: number | undefined;

	private _firstShownTracker: { shell: Set<TerminalShellType | undefined>; window: boolean } | undefined = undefined;

	constructor(
		private readonly _shellType: TerminalShellType | undefined,
		@IStorageService private readonly _storageService: IStorageService,
		@IExtensionService private readonly _extensionService: IExtensionService

	) {
		super();
		this._done = this._storageService.getBoolean(TERMINAL_SUGGEST_DISCOVERABILITY_KEY, StorageScope.APPLICATION, false);
		this._count = this._storageService.getNumber(TERMINAL_SUGGEST_DISCOVERABILITY_COUNT_KEY, StorageScope.APPLICATION, 0);
		this._register(this._extensionService.onWillStop(() => this._firstShownTracker = undefined));
	}

	get done(): boolean {
		return this._done;
	}

	resetState(): void {
		consoleObservableLogger.debug('>>> Entering resetState()');
		this._done = false;
		this._count = 0;
		this._start = undefined;
		consoleObservableLogger.debug(`resetState(): this._done → ${this._done}`);
		consoleObservableLogger.debug(`resetState(): this._firstShownTracker → ${this._firstShownTracker}`);
		this._firstShownTracker = undefined;
	}

	resetTimer(): void {
		if (this._timeout) {
			consoleObservableLogger.debug('>>> Entering resetTimer()');
			this._timeout.cancel();
			this._timeout = undefined;
		}
		this._start = undefined;
		consoleObservableLogger.debug(`resetTimer(): this._start → ${this._start}`);
	}

	update(widgetElt: HTMLElement | undefined): void {
		if (this._done) {
			consoleObservableLogger.debug(`>>> Entering update(widgetElt=${widgetElt})`);
			consoleObservableLogger.debug(`<<< Exiting update(widgetElt=${widgetElt})`);
			return;
		}
		this._count++;
		this._storageService.store(TERMINAL_SUGGEST_DISCOVERABILITY_COUNT_KEY, this._count, StorageScope.APPLICATION, StorageTarget.USER);
		if (widgetElt && !widgetElt.classList.contains('increased-discoverability')) {
			widgetElt.classList.add('increased-discoverability');
		}
		if (this._count >= TERMINAL_SUGGEST_DISCOVERABILITY_MAX_COUNT) {
			this._setDone(widgetElt);
		} else if (!this._start) {
			this.resetTimer();
			this._start = Date.now();
			this._timeout = this._register(new TimeoutTimer(() => {
				this._setDone(widgetElt);
			}, TERMINAL_SUGGEST_DISCOVERABILITY_MIN_MS));
		}
	}

	private _setDone(widgetElt: HTMLElement | undefined) {
		consoleObservableLogger.debug(`>>> Entering _setDone(widgetElt=${widgetElt})`);
		this._done = true;
		this._storageService.store(TERMINAL_SUGGEST_DISCOVERABILITY_KEY, true, StorageScope.APPLICATION, StorageTarget.USER);
		if (widgetElt) {
			consoleObservableLogger.debug(`_setDone(widgetElt=${widgetElt}): this._done → ${this._done}`);
			widgetElt.classList.remove('increased-discoverability');
		}
		if (this._timeout) {
			this._timeout.cancel();
			this._timeout = undefined;
		}
		this._start = undefined;
		consoleObservableLogger.debug(`_setDone(widgetElt=${widgetElt}): this._timeout → ${this._timeout}`);
	}

	getFirstShown(shellType: TerminalShellType | undefined): { window: boolean; shell: boolean } {
		if (!this._firstShownTracker) {
			consoleObservableLogger.debug(`>>> Entering getFirstShown(shellType=${shellType})`);
			this._firstShownTracker = {
				window: true,
				shell: new Set([shellType])
			};
			consoleObservableLogger.debug(`getFirstShown(shellType=${shellType}): this._firstShownTracker → ${this._firstShownTracker}`);
			consoleObservableLogger.debug(`<<< Exiting getFirstShown(shellType=${shellType})`);
			return { window: true, shell: true };
		}

		const isFirstForWindow = this._firstShownTracker.window;
		const isFirstForShell = !this._firstShownTracker.shell.has(shellType);
		consoleObservableLogger.debug(`getFirstShown(shellType=${shellType}): isFirstForShell → ${isFirstForShell}`);

		if (isFirstForWindow || isFirstForShell) {
			this.updateShown();
		}

		return {
			window: isFirstForWindow,
			shell: isFirstForShell
		};
	}

	updateShown(): void {
		if (!this._shellType || !this._firstShownTracker) {
			consoleObservableLogger.debug('>>> Entering updateShown()');
			consoleObservableLogger.debug('<<< Exiting updateShown()');
			return;
		}

		this._firstShownTracker.window = false;
		this._firstShownTracker.shell.add(this._shellType);
	}
}
