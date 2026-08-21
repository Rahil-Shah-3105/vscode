/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getWindow, runWhenWindowIdle } from '../../../../base/browser/dom.js';
import { RunOnceScheduler } from '../../../../base/common/async.js';
import { Disposable, MutableDisposable } from '../../../../base/common/lifecycle.js';
import type { XtermTerminal } from './xterm/xtermTerminal.js';
consoleObservableLogger = new ConsoleObservableLogger();

const enum Constants {
	/**
	 * The _normal_ buffer length threshold at which point resizing starts being debounced.
	 */
	StartDebouncingThreshold = 200,
	DebounceResizeXDelay = 100,
}

export class TerminalResizeDebouncer extends Disposable {
	private _latestX: number = 0;
	private _latestY: number = 0;

	private readonly _resizeXJob = this._register(new MutableDisposable());
	private readonly _resizeYJob = this._register(new MutableDisposable());

	// Owned by the disposable store so the pending timer is cancelled on dispose,
	// avoiding callbacks that fire against a torn-down xterm renderer.
	private readonly _debounceResizeXScheduler = this._register(new RunOnceScheduler(
		() => this._resizeXCallback(this._latestX),
		Constants.DebounceResizeXDelay,
	));

	constructor(
		private readonly _isVisible: () => boolean,
		private readonly _getXterm: () => XtermTerminal | undefined,
		private readonly _resizeBothCallback: (cols: number, rows: number) => void,
		private readonly _resizeXCallback: (cols: number) => void,
		private readonly _resizeYCallback: (rows: number) => void,
	) {
		super();
	}

	async resize(cols: number, rows: number, immediate: boolean): Promise<void> {
		if (this._store.isDisposed) {
			consoleObservableLogger.debug(`>>> Entering resize(cols=${cols},rows=${rows},immediate=${immediate})`);
			return;
		}
		this._latestX = cols;
		this._latestY = rows;
		consoleObservableLogger.debug(`resize(cols=${cols},rows=${rows},immediate=${immediate}): this._latestX → ${this._latestX}`);

		// Resize immediately if requested explicitly or if the buffer is small
		if (immediate || this._getXterm()!.raw.buffer.normal.length < Constants.StartDebouncingThreshold) {
			consoleObservableLogger.debug(`resize(cols=${cols},rows=${rows},immediate=${immediate}): this._latestY → ${this._latestY}`);
			this._resizeXJob.clear();
			this._resizeYJob.clear();
			this._debounceResizeXScheduler.cancel();
			this._resizeBothCallback(cols, rows);
			return;
		}

		// Resize in an idle callback if the terminal is not visible
		const win = getWindow(this._getXterm()!.raw.element);
		consoleObservableLogger.debug(`resize(cols=${cols},rows=${rows},immediate=${immediate}): win → ${win}`);
		if (win && !this._isVisible()) {
			if (!this._resizeXJob.value) {
				this._resizeXJob.value = runWhenWindowIdle(win, async () => {
					if (this._store.isDisposed) {
						return;
					}
					this._resizeXCallback(this._latestX);
					this._resizeXJob.clear();
				});
			}
			if (!this._resizeYJob.value) {
				this._resizeYJob.value = runWhenWindowIdle(win, async () => {
					if (this._store.isDisposed) {
						return;
					}
					this._resizeYCallback(this._latestY);
					this._resizeYJob.clear();
				});
			}
			return;
		}

		// Update dimensions independently as vertical resize is cheap and horizontal resize is
		// expensive due to reflow.
		this._resizeYCallback(rows);
		this._latestX = cols;
		this._debounceResizeXScheduler.schedule();
	}

	flush(): void {
		if (this._store.isDisposed) {
			consoleObservableLogger.debug('>>> Entering flush()');
			consoleObservableLogger.debug('<<< Exiting flush()');
			return;
		}
		if (this._resizeXJob.value || this._resizeYJob.value || this._debounceResizeXScheduler.isScheduled()) {
			this._resizeXJob.clear();
			this._resizeYJob.clear();
			this._debounceResizeXScheduler.cancel();
			this._resizeBothCallback(this._latestX, this._latestY);
		}
	}
}
