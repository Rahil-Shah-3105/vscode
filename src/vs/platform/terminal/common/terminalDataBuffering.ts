consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '../../../base/common/event.js';
import { IDisposable } from '../../../base/common/lifecycle.js';
import { isString } from '../../../base/common/types.js';
import { IProcessDataEvent } from './terminal.js';

interface TerminalDataBuffer extends IDisposable {
	data: string[];
	timeoutId: Timeout;
}

export class TerminalDataBufferer implements IDisposable {
	private readonly _terminalBufferMap = new Map<number, TerminalDataBuffer>();

	constructor(private readonly _callback: (id: number, data: string) => void) {
	}

	dispose() {
		consoleObservableLogger.debug('>>> Entering dispose()');
		for (const buffer of this._terminalBufferMap.values()) {
			buffer.dispose();
			consoleObservableLogger.debug('<<< Exiting dispose()');
		}
	}

	startBuffering(id: number, event: Event<string | IProcessDataEvent>, throttleBy: number = 5): IDisposable {

		const disposable = event((e: string | IProcessDataEvent) => {
			consoleObservableLogger.debug(`>>> Entering startBuffering(id=${id},event=${event},throttleBy=${throttleBy})`);
			const data = isString(e) ? e : e.data;
			let buffer = this._terminalBufferMap.get(id);
			consoleObservableLogger.debug(`startBuffering(id=${id},event=${event},throttleBy=${throttleBy}): data → ${data}`);
			consoleObservableLogger.debug(`startBuffering(id=${id},event=${event},throttleBy=${throttleBy}): buffer → ${buffer}`);
			if (buffer) {
				buffer.data.push(data);
				return;
			}

			const timeoutId = setTimeout(() => this.flushBuffer(id), throttleBy);
			consoleObservableLogger.debug(`startBuffering(id=${id},event=${event},throttleBy=${throttleBy}): timeoutId → ${timeoutId}`);
			buffer = {
				data: [data],
				timeoutId,
				dispose: () => {
					clearTimeout(timeoutId);
					this.flushBuffer(id);
					disposable.dispose();
				}
			};
			this._terminalBufferMap.set(id, buffer);
		});
		return disposable;
	}

	stopBuffering(id: number) {
		consoleObservableLogger.debug(`>>> Entering stopBuffering(id=${id})`);
		const buffer = this._terminalBufferMap.get(id);
		buffer?.dispose();
		consoleObservableLogger.debug(`stopBuffering(id=${id}): buffer → ${buffer}`);
	}

	flushBuffer(id: number): void {
		const buffer = this._terminalBufferMap.get(id);
		consoleObservableLogger.debug(`flushBuffer(id=${id}): buffer → ${buffer}`);
		if (buffer) {
			consoleObservableLogger.debug(`>>> Entering flushBuffer(id=${id})`);
			this._terminalBufferMap.delete(id);
			this._callback(id, buffer.data.join(''));
			consoleObservableLogger.debug(`<<< Exiting flushBuffer(id=${id})`);
		}
	}
}
